import { parseP6ReceiptProfile, type P6ReceiptProfile } from "../workflows/p6-review.js";
import type { AdminProofResponse } from "./json-transport.js";
import { adminInstapayCanViewProof, adminInstapayCommand, isAdminInstapayAction, adminInstapayAttempt, adminInstapayFilter, adminInstapayPage, type AdminInstapayAction, type AdminInstapayFilter, type AdminInstapayDetail } from "./instapay-model.js";
import { adminOrderAnalytics, adminAnalyticsRange, type AdminAnalyticsRange } from "./analytics-model.js";
import { adminCustomerDetail, adminCustomersPage } from "./customers-model.js";
import type { P5OrderAction } from "../workflows/p5-order-policy.js";
import { adminOrderDetail, adminOrderCommand, type AdminOrderDetail } from "./order-detail-model.js";
import type { P8AdminRead, P8AdminCommand, P8HttpResponse } from "../workspace/p8-contract.js";
import { parseP5Search } from "../workflows/p5-validation.js";
import { AdminSession, type AdminSessionState } from "./session.js";
import { adminRecordId, adminOrdersPage, ADMIN_RECORD_PAGE_SIZE } from "./orders-model.js";
import { AdminOrdersView, type AdminSection } from "./orders-view.js";

/** Narrow lifecycle port also allows native-DOM tests without a second business implementation. */
export interface AdminOrdersSession {
  connect(): Promise<boolean>;
  read(command: P8AdminRead): Promise<P8HttpResponse>;
  command(command: P8AdminCommand): Promise<P8HttpResponse>;
  proof?(attemptId: string): Promise<AdminProofResponse>;
  snapshot(): AdminSessionState;
  close(): void;
}

/** Legacy Orders entry now owns workspace sections, one page or detail only. Mount only after protected host/assets/CSP wiring, never on the public shell. */
export class AdminOrdersController {
  private readonly view: AdminOrdersView;
  private readonly document: Document;
  private generation = 0;
  private busy = false;
  private disposed = false;
  private query: string | undefined;
  private instapayFilter: AdminInstapayFilter | undefined;
  private range: AdminAnalyticsRange | undefined;
  private nextCursor: string | undefined;
  private detailAttempt: AdminInstapayDetail | undefined;
  private proofUrl: string | undefined;
  private detailOrder: AdminOrderDetail | undefined;
  private selectedId: string | undefined;
  private selectedAction: P5OrderAction | AdminInstapayAction | undefined;
  private readonly onPageHide = () => this.clear(false);
  private readonly onVisibility = () => { if (this.document.hidden) this.clear(false); };

  public constructor(root: HTMLElement, private readonly session: AdminOrdersSession = new AdminSession(), private readonly receiptProfile:P6ReceiptProfile = "private", navigation: { readonly receiptSupport?: (id: string) => void } = {}) {
    parseP6ReceiptProfile(receiptProfile);
    if (receiptProfile === "private" && typeof session.proof !== "function") throw new Error("Private workspace requires its file session.");
    this.document = root.ownerDocument;
    this.view = new AdminOrdersView(root, {
      ...(receiptProfile !== "telegram" || navigation.receiptSupport === undefined ? {} : { receiptSupport: (id: string) => {
        if (this.disposed || this.busy || this.document.hidden || this.detailAttempt?.attempt_id !== id || this.session.snapshot().kind !== "ready") return;
        navigation.receiptSupport!(id);
      } }),
      showProof: () => { void this.showProof(); }, hideProof: () => this.hideProof(), proofError: () => this.hideProof(true),
      filterInstapay: (state, code) => { void this.filterInstapay(state, code); }, openAttempt: (id) => { void this.openAttempt(id); },
      analytics: (from, to) => { void this.analytics(from, to); },
      selectSection: (section) => { void this.selectSection(section); }, openCustomer: (id) => { void this.openCustomer(id); },
      connect: () => { void this.connect(); }, refresh: () => { void this.refresh(); },
      search: (query) => { void this.search(query); }, next: () => { void this.next(); }, close: () => this.clear(),
      open: (id) => { void this.open(id); }, review: (kind) => this.review(kind),
      submit: (value, confirmed) => { void this.submit(value, confirmed); }, cancelReview: () => this.cancelReview(), reload: () => { void this.reload(); },
    }, receiptProfile);
    this.document.defaultView?.addEventListener("pagehide", this.onPageHide);
    this.document.addEventListener("visibilitychange", this.onVisibility);
    this.view.render("idle", undefined, "", false);
  }
  public async connect(): Promise<void> {
    if (this.disposed || this.busy || this.document.hidden) return;
    const generation = ++this.generation; this.busy = true; this.query = undefined; this.range = undefined; this.instapayFilter = undefined; this.nextCursor = undefined;
    this.releaseProof(); this.detailAttempt = undefined; this.detailOrder = undefined; this.selectedId = undefined; this.selectedAction = undefined;
    this.view.render("loading");
    try {
      const connected = await this.session.connect();
      if (generation !== this.generation || this.disposed) return;
      if (!connected) { this.view.render(this.session.snapshot().kind === "denied" ? "denied" : "error"); return; }
      await this.load(generation);
    } catch {
      if (generation === this.generation && !this.disposed) { this.session.close(); this.view.render("error"); }
    } finally { if (generation === this.generation) this.busy = false; }
  }
  private async load(generation: number, cursor?: string): Promise<void> {
    this.nextCursor = undefined;
    if (this.view.section === "analytics" && this.range === undefined) { this.view.render("range"); return; }
    const command: P8AdminRead = this.view.section === "instapay"
      ? { kind: "instapay_attempts", limit: ADMIN_RECORD_PAGE_SIZE, ...this.instapayFilter, ...(cursor === undefined ? {} : { cursor }) }
      : this.view.section === "analytics"
      ? { kind: "order_analytics", ...this.range! }
      : { kind: this.view.section, limit: ADMIN_RECORD_PAGE_SIZE,
        ...(cursor === undefined ? {} : { cursor }), ...(this.query === undefined ? {} : { query: this.query }) };
    const result = await this.session.read(command);
    if (generation !== this.generation || this.disposed) return;
    if (result.status === 401 || result.status === 403) {
      this.session.close(); this.query = undefined; this.range = undefined; this.instapayFilter = undefined; this.view.render("denied"); return;
    }
    if (result.status !== 200) throw new Error("The record read did not complete.");
    if (this.view.section === "analytics") { this.view.analytics(adminOrderAnalytics(result.data), this.range!); return; }
    const page = this.view.section === "instapay" ? adminInstapayPage(result.data, result.nextCursor, this.instapayFilter ?? adminInstapayFilter(), this.receiptProfile)
      : this.view.section === "orders" ? adminOrdersPage(result.data) : adminCustomersPage(result.data);
    if (cursor !== undefined && page.nextCursor === cursor) throw new Error("The record continuation did not advance.");
    this.nextCursor = page.nextCursor;
    const length = "attempts" in page ? page.attempts.length : "orders" in page ? page.orders.length : page.customers.length;
    this.view.render(length === 0 ? "empty" : "ready", page, this.query ?? "", true, undefined, this.instapayFilter);
  }
  private async read(query: string | undefined, cursor?: string): Promise<void> {
    if (this.disposed || this.busy || this.document.hidden || this.session.snapshot().kind !== "ready") return;
    const generation = ++this.generation; this.busy = true; this.query = query; this.nextCursor = undefined;
    this.releaseProof(); this.detailAttempt = undefined; this.detailOrder = undefined; this.selectedId = undefined; this.selectedAction = undefined;
    this.view.render("loading");
    try { await this.load(generation, cursor); }
    catch {
      if (generation === this.generation && !this.disposed) {
        const denied = this.session.snapshot().kind === "denied";
        this.session.close(); this.query = undefined; this.range = undefined; this.instapayFilter = undefined; this.nextCursor = undefined;
        this.view.render(denied ? "denied" : "error");
      }
    } finally { if (generation === this.generation) this.busy = false; }
  }
  /** One section owner: no cached records, browser history or second session lifecycle. */
  public async selectSection(section: AdminSection): Promise<void> {
    if (this.disposed || this.busy || this.document.hidden || !["orders", "customers", "analytics", "instapay"].includes(section)) return;
    this.view.section = section; this.releaseProof(); this.detailAttempt = undefined; this.detailOrder = undefined; this.selectedAction = undefined; this.selectedId = undefined;
    this.query = undefined; this.range = undefined; this.instapayFilter = undefined; this.nextCursor = undefined;
    if (this.session.snapshot().kind === "ready") await this.read(undefined);
    else this.view.render("idle");
  }
  public async analytics(from: string, to: string): Promise<void> {
    if (this.disposed || this.busy || this.document.hidden || this.view.section !== "analytics" || this.session.snapshot().kind !== "ready") return;
    this.range = undefined; this.instapayFilter = undefined;
    try { this.range = adminAnalyticsRange(from, to); }
    catch { this.view.render("invalid_range"); return; }
    await this.read(undefined);
  }
  public async filterInstapay(state: string, code: string): Promise<void> {
    if (this.disposed || this.busy || this.selectedAction !== undefined || this.document.hidden || this.view.section !== "instapay" || this.session.snapshot().kind !== "ready") return;
    try { this.instapayFilter = adminInstapayFilter(state, code); }
    catch {
      this.releaseProof(); this.detailAttempt = undefined; this.instapayFilter = undefined; this.nextCursor = undefined; this.selectedId = undefined;
      this.view.render("invalid_filter"); return;
    }
    await this.read(undefined);
  }
  /** One transient image only; removed before revocation, never saved or treated as payment. */
  private releaseProof(): void {
    this.view.removeProof();
    if (this.proofUrl !== undefined) this.document.defaultView!.URL.revokeObjectURL(this.proofUrl);
    this.proofUrl = undefined;
  }
  public hideProof(failed = false): void {
    if (this.disposed || this.busy || this.selectedAction !== undefined || this.detailAttempt === undefined) return;
    this.releaseProof(); this.view.attemptDetail(this.detailAttempt, undefined, failed);
  }
  public async showProof(): Promise<void> {
    const attempt = this.detailAttempt;
    if (this.disposed || this.busy || this.selectedAction !== undefined || this.document.hidden || this.view.section !== "instapay" || this.session.snapshot().kind !== "ready" || attempt === undefined || this.receiptProfile === "telegram" || !adminInstapayCanViewProof(attempt) || this.proofUrl !== undefined) return;
    const generation = ++this.generation; this.busy = true; this.releaseProof(); this.view.render("loading");
    try {
      const result = await this.session.proof!(attempt.attempt_id);
      if (generation !== this.generation || this.disposed) return;
      if (result.status === 401 || result.status === 403) { this.denied(); return; }
      if (result.status !== 200 || result.image === undefined) throw new Error("The private proof did not load.");
      this.proofUrl = this.document.defaultView!.URL.createObjectURL(result.image);
      this.view.attemptDetail(attempt, this.proofUrl);
    } catch {
      if (generation === this.generation && !this.disposed) {
        this.releaseProof(); this.detailAttempt = undefined; this.selectedId = undefined; this.session.close(); this.view.render("error");
      }
    } finally { if (generation === this.generation) this.busy = false; }
  }
  public async refresh(): Promise<void> { await this.read(this.query); }
  public async search(value: string): Promise<void> {
    if (this.disposed || this.busy || this.document.hidden || this.session.snapshot().kind !== "ready") return;
    if (this.view.section === "analytics" || this.view.section === "instapay") return;
    let query: string | undefined;
    try { query = parseP5Search(value); }
    catch { this.nextCursor = undefined; this.releaseProof(); this.detailAttempt = undefined; this.detailOrder = undefined; this.selectedId = undefined; this.selectedAction = undefined; this.view.render("invalid_search", undefined, this.query ?? ""); return; }
    await this.read(query);
  }
  public async next(): Promise<void> {
    const cursor = this.nextCursor;
    if (cursor !== undefined) await this.read(this.query, cursor);
  }
  private denied(): void {
    this.session.close(); this.releaseProof(); this.detailAttempt = undefined; this.detailOrder = undefined; this.selectedId = undefined; this.selectedAction = undefined;
    this.query = undefined; this.range = undefined; this.instapayFilter = undefined; this.nextCursor = undefined; this.view.render("denied");
  }
  private async loadDetail(generation: number, id: string): Promise<void> {
    const result = await this.session.read(this.view.section === "instapay" ? { kind: "instapay_attempt", attemptId: id } : this.view.section === "orders" ? { kind: "order", orderId: id } : { kind: "customer", customerId: id });
    if (generation !== this.generation || this.disposed) return;
    if (result.status === 401 || result.status === 403) { this.denied(); return; }
    if (result.status !== 200) throw new Error("The record detail did not load.");
    if (this.view.section === "instapay") {
      const attempt = adminInstapayAttempt(result.data, id, this.receiptProfile);
      this.detailAttempt = attempt; this.selectedId = id; this.view.attemptDetail(attempt);
    } else if (this.view.section === "customers") {
      const customer = adminCustomerDetail(result.data, id);
      this.selectedId = id; this.view.customerDetail(customer);
    } else {
      const order = adminOrderDetail(result.data, id);
      this.detailOrder = order; this.selectedId = id; this.view.detail(order);
    }
  }
  public async open(id: string): Promise<void> { await this.openRecord(id, "orders"); }
  public async openAttempt(id: string): Promise<void> { await this.openRecord(id, "instapay"); }
  public async openCustomer(id: string): Promise<void> { await this.openRecord(id, "customers"); }
  private async openRecord(id: string, section: Exclude<AdminSection, "analytics">): Promise<void> {
    if (this.disposed || this.busy || this.document.hidden || this.session.snapshot().kind !== "ready") return;
    if (!adminRecordId.safeParse(id).success) return;
    this.view.section = section;
    const generation = ++this.generation; this.busy = true;
    this.releaseProof(); this.detailAttempt = undefined; this.detailOrder = undefined; this.selectedAction = undefined; this.selectedId = id; this.query = undefined; this.range = undefined; this.instapayFilter = undefined; this.nextCursor = undefined;
    this.view.render("loading");
    try { await this.loadDetail(generation, id); }
    catch {
      if (generation === this.generation && !this.disposed) { this.session.close(); this.selectedId = undefined; this.view.render("error"); }
    } finally { if (generation === this.generation) this.busy = false; }
  }
  public async reload(): Promise<void> { if (this.selectedId !== undefined && this.view.section !== "analytics") await this.openRecord(this.selectedId, this.view.section); }
  public review(kind: P5OrderAction | AdminInstapayAction): void {
    if (this.disposed || this.busy || this.document.hidden || this.session.snapshot().kind !== "ready") return;
    if (isAdminInstapayAction(kind)) {
      if (this.view.section !== "instapay" || this.detailAttempt === undefined || !this.detailAttempt.allowedActions.includes(kind)) return;
      this.releaseProof(); this.selectedAction = kind; this.view.attemptDetail(this.detailAttempt, undefined, false, kind);
    } else {
      if (this.view.section !== "orders" || this.detailOrder === undefined || !this.detailOrder.allowedActions.includes(kind)) return;
      this.selectedAction = kind; this.view.detail(this.detailOrder, kind);
    }
  }
  public cancelReview(): void {
    if (this.disposed || this.busy || this.document.hidden) return;
    this.releaseProof(); this.selectedAction = undefined;
    if (this.view.section === "instapay" && this.detailAttempt !== undefined) this.view.attemptDetail(this.detailAttempt);
    else if (this.view.section === "orders" && this.detailOrder !== undefined) this.view.detail(this.detailOrder);
  }
  public async submit(value: string, confirmed: boolean): Promise<void> {
    const order = this.detailOrder; const attempt = this.detailAttempt; const kind = this.selectedAction;
    if (this.disposed || this.busy || this.document.hidden || kind === undefined || this.session.snapshot().kind !== "ready") return;
    let command: P8AdminCommand; let id: string;
    if (isAdminInstapayAction(kind)) {
      if (this.view.section !== "instapay" || attempt === undefined) return;
      id = attempt.attempt_id;
      try { command = adminInstapayCommand(attempt, kind, value, confirmed); }
      catch { this.view.attemptDetail(attempt, undefined, false, kind, true); return; }
    } else {
      if (this.view.section !== "orders" || order === undefined) return;
      id = order.id;
      try { command = adminOrderCommand(order, kind, value, confirmed); }
      catch { this.view.detail(order, kind, true); return; }
    }
    const generation = ++this.generation; this.busy = true;
    this.releaseProof(); this.detailAttempt = undefined; this.detailOrder = undefined; this.selectedAction = undefined;
    this.view.render("loading");
    try {
      const result = await this.session.command(command);
      if (generation !== this.generation || this.disposed) return;
      if (result.status === 401 || result.status === 403) { this.denied(); return; }
      if (result.status === 409 || result.status === 422) { this.view.render(result.status === 409 ? "conflict" : "rejected"); return; }
      if (result.status !== 200) throw new Error("The action outcome is not confirmed.");
      await this.loadDetail(generation, id);
    } catch {
      if (generation === this.generation && !this.disposed) { this.session.close(); this.releaseProof(); this.detailAttempt = undefined; this.detailOrder = undefined; this.selectedId = undefined; this.view.render("uncertain"); }
    } finally { if (generation === this.generation) this.busy = false; }
  }
  /** Synchronous privacy clear; never an Access logout assertion or automatic resume. */
  public clear(focus = true): void {
    if (this.disposed) return;
    this.generation++; this.busy = false; this.query = undefined; this.range = undefined; this.instapayFilter = undefined; this.nextCursor = undefined;
    this.releaseProof(); this.detailAttempt = undefined; this.detailOrder = undefined; this.selectedId = undefined; this.selectedAction = undefined;
    this.session.close(); this.view.render("paused", undefined, "", focus);
  }
  public destroy(): void {
    if (this.disposed) return;
    this.clear(false); this.disposed = true;
    this.document.defaultView?.removeEventListener("pagehide", this.onPageHide);
    this.document.removeEventListener("visibilitychange", this.onVisibility);
    this.view.destroy();
  }
}
