/** Staff connection lifecycle only. Server Access/host/CSRF checks authorize every request, never this state. */
import { isAdminActorId, readAdminCsrfCookie } from "../security/admin-contract.js";
import { p8AdminCommandRequest, p8AdminReadRequest } from "../workspace/p8-admin-client.js";
import type { P8AdminCommand, P8AdminRead, P8HttpRequest, P8HttpResponse } from "../workspace/p8-contract.js";
import { AdminConnectionError, AdminJsonTransport, type AdminJsonTransportOptions, type AdminProofResponse } from "./json-transport.js";

export type AdminSessionState =
  | { readonly kind: "idle" | "connecting" | "denied" | "error" | "closed" }
  | { readonly kind: "ready"; readonly actor: { readonly id: string; readonly capability: "staff" } };
export interface AdminSessionOptions extends AdminJsonTransportOptions { readonly readCookies?: () => string }

export class AdminSession {
  private readonly readCookies: () => string;
  private transport: AdminJsonTransport | undefined;
  private generation = 0;
  private state: AdminSessionState = { kind: "idle" };
  public constructor(private readonly options: AdminSessionOptions = {}) {
    this.readCookies = options.readCookies ?? (() => document.cookie);
  }
  public snapshot(): AdminSessionState {
    return this.state.kind === "ready" ? { kind: "ready", actor: { ...this.state.actor } } : { ...this.state };
  }
  private retire(kind: "connecting" | "denied" | "error" | "closed"): number {
    this.generation++; this.transport?.close(); this.transport = undefined; this.state = { kind };
    return this.generation;
  }
  /** Explicit only: no polling, hidden reauthentication, automatic write replay or fake login. */
  public async connect(): Promise<boolean> {
    const generation = this.retire("connecting");
    try {
      const transport = new AdminJsonTransport(this.options); this.transport = transport;
      const response = await transport.send({ method: "GET", path: "/api/v1/admin/bootstrap", headers: { "Cache-Control": "no-store" } });
      if (generation !== this.generation) return false;
      if (response.status === 401 || response.status === 403) { this.retire("denied"); return false; }
      const data = response.data as { actor?: { id?: unknown; capability?: unknown }; csrf_cookie?: unknown } | undefined;
      if (response.status !== 200 || data?.csrf_cookie !== "issued" || !isAdminActorId(data.actor?.id)
        || data.actor?.capability !== "staff" || readAdminCsrfCookie(this.readCookies()) === undefined) {
        this.retire("error"); return false;
      }
      this.state = { kind: "ready", actor: { id: data.actor.id, capability: "staff" } };
      return true;
    } catch {
      if (generation === this.generation) this.retire("error");
      return false;
    }
  }
  private async request<T extends { readonly status: number }>(operation: (transport: AdminJsonTransport) => Promise<T>): Promise<T> {
    const transport = this.transport;
    const generation = this.generation;
    if (this.state.kind !== "ready" || transport === undefined) throw new AdminConnectionError("closed");
    try {
      const response = await operation(transport);
      if (generation !== this.generation) throw new AdminConnectionError("closed");
      if (response.status === 401 || response.status === 403) this.retire("denied");
      return response;
    } catch (error) {
      if (generation === this.generation && !(error instanceof AdminConnectionError && ["busy", "invalid_request"].includes(error.kind))) this.retire("error");
      throw error;
    }
  }
  public async read(command: P8AdminRead): Promise<P8HttpResponse> {
    let input: P8HttpRequest;
    try { input = p8AdminReadRequest(command); } catch { throw new AdminConnectionError("invalid_request"); }
    return await this.request((transport) => transport.send(input));
  }
  public async proof(attemptId: string): Promise<AdminProofResponse> {
    return await this.request((transport) => transport.readProof(attemptId));
  }
  public async command(command: P8AdminCommand): Promise<P8HttpResponse> {
    if (this.state.kind !== "ready") throw new AdminConnectionError("closed");
    let csrfToken: string | undefined;
    try { csrfToken = readAdminCsrfCookie(this.readCookies()); } catch { /* A blocked cookie read cannot authorize a command. */ }
    if (csrfToken === undefined) { this.retire("error"); throw new AdminConnectionError("invalid_request"); }
    let input: P8HttpRequest;
    try { input = p8AdminCommandRequest(command, { csrfToken }); } catch { throw new AdminConnectionError("invalid_request"); }
    return await this.request((transport) => transport.send(input));
  }
  /** Connection teardown, not an Access logout/revocation claim. Controllers must also clear their own DOM/data. */
  public close(): void { this.retire("closed"); }
}
