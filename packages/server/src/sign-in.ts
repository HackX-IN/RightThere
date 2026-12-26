import { randomBytes } from "node:crypto";
import {
  auth,
  type OAuthClientInformationContext,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { guardedFetch } from "./guarded-fetch.ts";
import { ToolboxError } from "./toolbox.ts";
import type { Vault } from "./vault.ts";

const PENDING_MS = 10 * 60_000;
export const CALLBACK_PATH = "/sign-in/callback";

interface SavedClient {
  redirectUrl: string;
  /** Typed by the owner, so it is never replaced by one we register ourselves. */
  own?: boolean;
  client: StoredOAuthClientInformation;
}

/** One source's sign-in at another service. Everything it keeps is encrypted in the vault. */
class SignIn implements OAuthClientProvider {
  readonly redirectUrl: string;
  readonly #vault: Vault;
  readonly #name: string;
  readonly #state = randomBytes(24).toString("base64url");
  #verifier = "";
  /** Set when the owner has to go there. */
  address: URL | undefined;

  constructor(vault: Vault, sourceId: string, redirectUrl: string) {
    this.#vault = vault;
    this.#name = `tool.${sourceId}`;
    this.redirectUrl = redirectUrl;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "RightThere",
      redirect_uris: [this.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  state(): string {
    return this.#state;
  }

  clientInformation(ctx?: OAuthClientInformationContext) {
    const saved = this.#read<SavedClient>("client");
    if (!saved) return undefined;
    if (saved.own) return saved.client;
    // A client is registered for one return address and one service.
    if (this.redirectUrl && saved.redirectUrl !== this.redirectUrl) return undefined;
    if (ctx && saved.client.issuer && saved.client.issuer !== ctx.issuer) return undefined;
    return saved.client;
  }

  saveClientInformation(client: StoredOAuthClientInformation): void {
    this.#write("client", { client, redirectUrl: this.redirectUrl } satisfies SavedClient);
  }

  tokens(ctx?: OAuthClientInformationContext) {
    const saved = this.#read<StoredOAuthTokens>("tokens");
    return ctx && saved?.issuer && saved.issuer !== ctx.issuer ? undefined : saved;
  }

  saveTokens(tokens: StoredOAuthTokens): void {
    this.#write("tokens", tokens);
  }

  redirectToAuthorization(address: URL): void {
    // Google only hands out a lasting sign-in when it is asked for one in its own way.
    if (address.hostname === "accounts.google.com") {
      address.searchParams.set("access_type", "offline");
      // And it asks which account, so that a second one is not silently the first again.
      address.searchParams.set("prompt", "select_account consent");
    }
    this.address = address;
  }

  saveCodeVerifier(verifier: string): void {
    this.#verifier = verifier;
  }

  codeVerifier(): string {
    return this.#verifier;
  }

  invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery"): void {
    if (scope === "all" || scope === "tokens") this.#vault.delete(`${this.#name}.tokens`);
    if (scope === "all" || scope === "client") {
      if (!this.#read<SavedClient>("client")?.own) this.#vault.delete(`${this.#name}.client`);
    }
  }

  #read<T>(part: string): T | undefined {
    const text = this.#vault.get(`${this.#name}.${part}`);
    return text ? (JSON.parse(text) as T) : undefined;
  }

  #write(part: string, value: unknown): void {
    this.#vault.set(`${this.#name}.${part}`, JSON.stringify(value));
  }
}

/** Starts sign-ins and matches the answer to the one that is waiting for it. */
export class SignIns {
  readonly #vault: Vault;
  readonly #pending = new Map<
    string,
    { signIn: SignIn; url: string; sourceId: string; until: number }
  >();

  constructor(vault: Vault) {
    this.#vault = vault;
  }

  /** For use while a bot works: it renews a sign-in, but never starts a new one. */
  provider(sourceId: string): OAuthClientProvider {
    return new SignIn(this.#vault, sourceId, "");
  }

  isSignedIn(sourceId: string): boolean {
    return this.#vault.get(`tool.${sourceId}.tokens`) !== undefined;
  }

  /** Saves the owner's own app at a service that does not let us register one. */
  saveClient(sourceId: string, clientId: string, clientSecret: string): void {
    const client = {
      client_id: clientId,
      ...(clientSecret && { client_secret: clientSecret }),
    };
    const saved: SavedClient = { own: true, redirectUrl: "", client };
    this.#vault.set(`tool.${sourceId}.client`, JSON.stringify(saved));
  }

  /** Returns the page where the owner signs in, or nothing if they already are. */
  async start(
    sourceId: string,
    url: string,
    origin: string,
    scope?: string,
  ): Promise<string | undefined> {
    const signIn = new SignIn(this.#vault, sourceId, origin + CALLBACK_PATH);
    try {
      const result = await auth(signIn, {
        serverUrl: url,
        fetchFn: guardedFetch() as typeof fetch,
        ...(scope && { scope }),
        forceReauthorization: true,
      });
      if (result === "AUTHORIZED") return undefined;
    } catch {
      throw new ToolboxError(
        "This service did not accept a sign-in. It may need a key, or an app you create there.",
      );
    }
    if (signIn.address?.protocol !== "https:") {
      throw new ToolboxError("This service offered an unsafe sign-in page.");
    }
    for (const [state, { until }] of this.#pending) {
      if (until < Date.now()) this.#pending.delete(state);
    }
    this.#pending.set(signIn.state(), { signIn, url, sourceId, until: Date.now() + PENDING_MS });
    return signIn.address.href;
  }

  /** Takes the answer from the browser. The state is random, used once, and proves it is ours. */
  async finish(query: URLSearchParams): Promise<string> {
    const state = query.get("state") ?? "";
    const pending = this.#pending.get(state);
    this.#pending.delete(state);
    const code = query.get("code");
    if (!pending || pending.until < Date.now() || !code) {
      throw new ToolboxError("This sign-in was cancelled or is too old. Start it again.");
    }
    const iss = query.get("iss");
    await auth(pending.signIn, {
      serverUrl: pending.url,
      authorizationCode: code,
      ...(iss && { iss }),
      fetchFn: guardedFetch() as typeof fetch,
    });
    return pending.sourceId;
  }

  forget(sourceId: string): void {
    for (const part of ["client", "tokens", "key"]) this.#vault.delete(`tool.${sourceId}.${part}`);
  }
}
