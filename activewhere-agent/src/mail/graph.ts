import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { PublicClientApplication, type ICachePlugin } from "@azure/msal-node";
import type { Config } from "../config.js";
import { info, chyba } from "../log.js";

const GRAPH = "https://graph.microsoft.com/v1.0";

/**
 * Oprávnenia, ktoré agent pýta.
 *
 * `Mail.ReadWrite` je najviac, čo dostane — vie čítať a zakladať koncepty.
 * `Mail.Send` zámerne NIE JE v zozname: agent tak nemá technickú možnosť
 * odoslať mail, aj keby sa o to pokúsil. Odosielaš vždy ty z Outlooku.
 */
const OPRAVNENIA = ["offline_access", "Mail.ReadWrite", "User.Read"];

/** Prihlásenie ostáva medzi spusteniami, aby si kód neopisoval každý deň. */
function cachePlugin(cesta: string): ICachePlugin {
  return {
    async beforeCacheAccess(ctx) {
      if (existsSync(cesta)) ctx.tokenCache.deserialize(readFileSync(cesta, "utf8"));
    },
    async afterCacheAccess(ctx) {
      if (!ctx.cacheHasChanged) return;
      mkdirSync(dirname(cesta), { recursive: true });
      // Súbor obsahuje prístup do tvojej schránky — ako heslo.
      writeFileSync(cesta, ctx.tokenCache.serialize(), { encoding: "utf8", mode: 0o600 });
    },
  };
}

/**
 * Poskladá dotaz do adresy.
 *
 * Zámerne nie `URLSearchParams` — tá kóduje medzeru ako `+`, čo je v OData
 * filtroch Graphu prinajmenšom nejednoznačné. `encodeURIComponent` dá `%20`,
 * ktorému rozumejú všetci rovnako.
 */
function query(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
}

export type GraphSprava = {
  id: string;
  subject: string | null;
  bodyPreview: string | null;
  body?: { contentType: string; content: string };
  from?: { emailAddress?: { address?: string; name?: string } };
  toRecipients?: { emailAddress?: { address?: string; name?: string } }[];
  receivedDateTime: string;
  sentDateTime?: string;
  isDraft?: boolean;
  conversationId?: string;
};

export class GraphKlient {
  private msal: PublicClientApplication;
  private ucet: string | null = null;

  constructor(private cfg: Config) {
    if (!cfg.mail.klientId) {
      throw new Error(
        "Chýba mail.klientId v config.json — bez registrácie aplikácie v Azure sa k schránke nedá dostať. Postup je v docs/outlook.md.",
      );
    }
    this.msal = new PublicClientApplication({
      auth: {
        clientId: cfg.mail.klientId,
        authority: `https://login.microsoftonline.com/${cfg.mail.tenant}`,
      },
      cache: { cachePlugin: cachePlugin(resolve(process.cwd(), cfg.mail.tokenCache)) },
    });
  }

  /**
   * Vráti platný prístupový token.
   *
   * Prvýkrát ťa vyzve otvoriť stránku Microsoftu a opísať kód. Potom sa už
   * obnovuje ticho na pozadí, kým platí uložené prihlásenie.
   */
  private async token(): Promise<string> {
    const cache = this.msal.getTokenCache();
    const ucty = await cache.getAllAccounts();
    const ucet = this.ucet ? ucty.find((u) => u.homeAccountId === this.ucet) : ucty[0];

    if (ucet) {
      try {
        const tiche = await this.msal.acquireTokenSilent({ account: ucet, scopes: OPRAVNENIA });
        if (tiche?.accessToken) {
          this.ucet = ucet.homeAccountId;
          return tiche.accessToken;
        }
      } catch {
        info("Uložené prihlásenie do Outlooku vypršalo, treba sa prihlásiť znova.");
      }
    }

    const vysledok = await this.msal.acquireTokenByDeviceCode({
      scopes: OPRAVNENIA,
      deviceCodeCallback: (odpoved) => {
        info("──────────────────────────────────────────────");
        info("Prihlásenie do Outlooku:");
        info(`  1. otvor ${odpoved.verificationUri}`);
        info(`  2. zadaj kód ${odpoved.userCode}`);
        info("──────────────────────────────────────────────");
      },
    });
    if (!vysledok?.accessToken) throw new Error("Prihlásenie do Outlooku sa nepodarilo.");
    this.ucet = vysledok.account?.homeAccountId ?? null;
    info(`Prihlásený ako ${vysledok.account?.username ?? "neznámy účet"}.`);
    return vysledok.accessToken;
  }

  private async zavolaj<T>(cesta: string, init?: RequestInit): Promise<T> {
    const odpoved = await fetch(`${GRAPH}${cesta}`, {
      ...init,
      headers: {
        authorization: `Bearer ${await this.token()}`,
        "content-type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!odpoved.ok) {
      const telo = await odpoved.text().catch(() => "");
      throw new Error(`Graph ${odpoved.status} na ${cesta}: ${telo.slice(0, 300)}`);
    }
    return (odpoved.status === 204 ? undefined : await odpoved.json()) as T;
  }

  /** Nové správy v doručenej pošte, od najnovšej. */
  async doruceneOd(odKedy: string, limit: number): Promise<GraphSprava[]> {
    const dotaz = query({
      $filter: `receivedDateTime gt ${odKedy}`,
      $orderby: "receivedDateTime desc",
      $top: String(limit),
      $select: "id,subject,bodyPreview,body,from,receivedDateTime,conversationId,isDraft",
    });
    const r = await this.zavolaj<{ value: GraphSprava[] }>(
      `/me/mailFolders/inbox/messages?${dotaz}`,
    );
    return r.value ?? [];
  }

  /** Tvoje odoslané správy — podklad na naučenie sa tvojho štýlu. */
  async odoslane(limit: number): Promise<GraphSprava[]> {
    const dotaz = query({
      $orderby: "sentDateTime desc",
      $top: String(limit),
      $select: "id,subject,body,toRecipients,sentDateTime",
    });
    const r = await this.zavolaj<{ value: GraphSprava[] }>(
      `/me/mailFolders/sentitems/messages?${dotaz}`,
    );
    return r.value ?? [];
  }

  /**
   * Založí koncept odpovede na danú správu.
   *
   * Použije `createReply`, takže koncept má správneho adresáta, predmet aj
   * naviazanie na pôvodné vlákno. Text sa doplní zvlášť. Koncept ostáva
   * v Outlooku a čaká, kým ho prečítaš a odošleš.
   */
  async konceptOdpovede(idSpravy: string, text: string): Promise<{ id: string }> {
    const koncept = await this.zavolaj<{ id: string }>(
      `/me/messages/${encodeURIComponent(idSpravy)}/createReply`,
      { method: "POST" },
    );
    await this.zavolaj(`/me/messages/${encodeURIComponent(koncept.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ body: { contentType: "text", content: text } }),
    });
    return koncept;
  }

  async ktoSom(): Promise<string> {
    try {
      const r = await this.zavolaj<{ mail?: string; userPrincipalName?: string }>(
        "/me?$select=mail,userPrincipalName",
      );
      return r.mail ?? r.userPrincipalName ?? "";
    } catch (e) {
      chyba(`Nepodarilo sa zistiť prihlásený účet: ${(e as Error).message}`);
      return "";
    }
  }
}
