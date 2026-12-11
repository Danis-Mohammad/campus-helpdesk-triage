import React, { useEffect, useRef, useState } from "react";
import "./styles.css";

// ==========================================
// 1. TYPES & CONSTANTS
// ==========================================
export type Role = "Staff" | "Student";
export interface Account { id: string; name: string; role: Role; team?: string; label: string; }
export interface Update { text: string; author: string; at: string; }
export interface Review {
  category: string; priority: string; team: string; handoff: string; status: string; updates: Update[]; firstResponseAt?: string;
}
export interface Request {
  id: string; subject: string; location: string; text: string; sender: string; studentId: string; channel: string; receivedAt: string; review: Review; attachment?: string;
}
export interface ReviewPatch { category?: string; priority?: string; team?: string; handoff?: string; status?: string; }
export interface Suggestion { category: string; priority: string; team: string; handoff: string; reason: string; reply: string; }

const CATEGORIES: Record<string, string> = { network: "Network", residence: "Hostel & Mess", accounts: "Accounts", student: "Student Office", labs: "Labs", exams: "Exams", other: "Other" };
const PRIORITIES = { high: "High", medium: "Medium", low: "Low" } as const;
const STATUSES = { new: "New", assigned: "Assigned", active: "In progress", resolved: "Resolved" } as const;
const TEAMS: Record<string, string> = { network: "Network Services", facilities: "Facilities & Hostel", accounts: "Accounts Office", student: "Student Services", labs: "Lab Support", exams: "Exam Cell" };

const dateFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const when = (value: string) => dateFormat.format(new Date(value));

function getSlaStatus(receivedAt: string, priority: string, firstResponseAt?: string) {
  if (firstResponseAt) return { text: "Responded", color: "#166534", isOverdue: false };
  const ageMs = Date.now() - new Date(receivedAt).getTime();
  const ageMins = Math.floor(ageMs / 60000);
  let targetMins = 1440;
  if (priority === "high") targetMins = 15;
  if (priority === "medium") targetMins = 240;
  const remaining = targetMins - ageMins;
  const isOverdue = remaining < 0;
  let timeText = "";
  if (ageMins < 60) timeText = `${ageMins}m`; 
  else if (ageMins < 1440) timeText = `${Math.floor(ageMins / 60)}h ${ageMins % 60}m`; 
  else timeText = `${Math.floor(ageMins / 1440)}d ${Math.floor((ageMins % 1440) / 60)}h`; 
  let color = "#166534";
  if (isOverdue) color = "#991b1b";
  else if (remaining < 30) color = "#92400e";
  return { text: `Waiting ${timeText}`, color, isOverdue };
}

// ==========================================
// 2. API HELPER (Now uses Secure Tokens)
// ==========================================
const BASE = "/api";
async function call<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (token) headers.set("X-Auth-Token", token); // Send token, not raw ID
  const res = await fetch(BASE + path, { ...init, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? "Request failed");
  }
  return res.json();
}
const api = {
  accounts: () => call<Account[]>("/accounts"),
  login: (body: any) => call<{ token: string, actor: Account }>("/login", { method: "POST", body: JSON.stringify(body) }),
  requests: (token: string) => call<Request[]>("/requests", {}, token),
  createRequest: (token: string, body: any) => call<{ id: string }>("/requests", { method: "POST", body: JSON.stringify(body) }, token),
  saveReview: (token: string, id: string, body: ReviewPatch) => call<any>(`/requests/${id}/review`, { method: "PATCH", body: JSON.stringify(body) }, token),
  sendUpdate: (token: string, id: string, text: string) => call<any>(`/requests/${id}/updates`, { method: "POST", body: JSON.stringify({ text }) }, token),
  suggest: (body: { subject: string; location: string; text: string }) => call<Suggestion>("/triage/suggest", { method: "POST", body: JSON.stringify(body) }),
};

// ==========================================
// 3. SUB-COMPONENTS
// ==========================================
function SignIn({ accounts, error, onSignIn }: { accounts: Account[]; error: string; onSignIn: (token: string, actor: Account) => void }) {
  const [mode, setMode] = useState<"student" | "staff">("student");
  const [name, setName] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [staffId, setStaffId] = useState("");
  const [loginError, setLoginError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const STAFF_IDS: Record<string, string> = { "STF-ADM-001": "staff", "STF-NET-001": "network", "STF-FAC-001": "facilities", "STF-ACC-001": "accounts", "STF-STU-001": "student", "STF-LAB-001": "labs", "STF-EXM-001": "exams" };
  const STUDENT_ROLLS: Record<string, string> = { "aman verma": "21CS001", "sara khan": "21CS002" };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    setIsSubmitting(true);

    let internalId = "";
    if (mode === "student") {
      const matched = accounts.find((a) => a.name.toLowerCase() === name.trim().toLowerCase() && a.role === "Student");
      if (matched && STUDENT_ROLLS[matched.name.toLowerCase()] === rollNo.trim().toUpperCase()) internalId = matched.id;
    } else {
      internalId = STAFF_IDS[staffId.trim().toUpperCase()] || "";
    }

    if (!internalId) {
      setLoginError(mode === "student" ? "Invalid name or roll number." : "Invalid Staff ID.");
      setIsSubmitting(false);
      return;
    }

    try {
      const res = await api.login({ id: internalId });
      onSignIn(res.token, res.actor);
    } catch (err: any) {
      setLoginError("Login failed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="signin" aria-labelledby="signin-title">
      <div className="signin-story">
        <div className="brand"><span aria-hidden="true">CH</span> Campus Helpdesk</div>
        <div>
          <h1 id="signin-title">Student Services Helpdesk</h1>
          <p>Report campus issues, triage with AI, and route tasks to the right team instantly.</p>
        </div>
        <p className="local-label" style={{ color: '#a4b8ae', fontSize: '0.9rem' }}>Local demo · Sample requests only</p>
      </div>
      
      <div className="signin-form">
        <div className="signin-card">
          <div className="toggle-container">
            <button type="button" onClick={() => { setMode("student"); setLoginError(""); }} className={`toggle-btn ${mode === "student" ? "active" : ""}`}>Student Portal</button>
            <button type="button" onClick={() => { setMode("staff"); setLoginError(""); }} className={`toggle-btn ${mode === "staff" ? "active" : ""}`}>Staff Portal</button>
          </div>
          
          <form onSubmit={handleLogin}>
            {mode === "student" ? (
              <>
                <label>Full Name<input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Aman Verma" required /></label>
                <label>Roll Number<input type="text" value={rollNo} onChange={(e) => setRollNo(e.target.value)} placeholder="e.g. 21CS001" required /></label>
              </>
            ) : (
              // FIXED: Removed the word "Encrypted"
              <label>Staff ID<input type="text" value={staffId} onChange={(e) => setStaffId(e.target.value)} placeholder="e.g. STF-NET-001" required /></label>
            )}
            {loginError && <p className="error" role="alert">{loginError}</p>}
            {error && <p className="error" role="alert">{error}</p>}
            <button type="submit" className="primary" style={{ marginTop: '1rem', width: '100%', padding: '0.8rem' }} disabled={isSubmitting}>
              {isSubmitting ? "Authenticating..." : "Sign In"}
            </button>
          </form>

          <div className="demo-creds">
            <p><strong>Demo Credentials:</strong></p>
            <p>Student: <code>Aman Verma</code> / <code>21CS001</code></p>
            <p>Staff: <code>STF-NET-001</code> (Network) or <code>STF-ADM-001</code> (Helpdesk)</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function RequestList({ requests, selectedId, staff, onPick }: { requests: Request[]; selectedId: string | null; staff: boolean; onPick: (id: string) => void }) {
  if (!requests.length) return <p className="empty">No requests match this view.</p>;
  return (
    <div className="request-list">
      {requests.map((r) => (
        <button key={r.id} type="button" className="request-row" aria-current={r.id === selectedId} onClick={() => onPick(r.id)}>
          <div className="avatar">{r.sender.charAt(0).toUpperCase()}</div>
          <div className="row-content">
            <span className="row-meta">
              <span>{staff ? r.sender : "You"}</span>
              <span>{when(r.receivedAt)}</span>
            </span>
            <strong className="row-title">{r.subject}</strong>
            <span className="badges">
              <span className={`pill pill-${r.review.status}`}>{STATUSES[r.review.status as keyof typeof STATUSES] ?? r.review.status}</span>
              {staff && r.review.priority && <span className={`priority priority-${r.review.priority}`}>{PRIORITIES[r.review.priority as keyof typeof PRIORITIES]}</span>}
              {staff && r.review.status !== "resolved" && (
                <span style={{ fontSize: '0.75rem', fontWeight: 'bold', color: getSlaStatus(r.receivedAt, r.review.priority, r.review.firstResponseAt).color }}>
                  ⏱ {getSlaStatus(r.receivedAt, r.review.priority, r.review.firstResponseAt).text}
                </span>
              )}
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}

function Assistant({ request, onApply, onNotice }: { request: Request; onApply: (s: Suggestion) => void; onNotice: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Suggestion | null>(null);
  const [error, setError] = useState("");
  async function generate() {
    setBusy(true); setError(""); setResult(null);
    try { setResult(await api.suggest({ subject: request.subject, location: request.location, text: request.text })); }
    catch (e: any) { setError(e.message ?? "The assistant couldn't prepare a draft."); }
    finally { setBusy(false); }
  }
  return (
    <section className="assistant">
      <div className="assistant-head"><h3>Triage Assistant</h3><span className="assistant-label">ML Model</span></div>
      <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>Preview a suggested category, priority, handoff, and reply. You still approve what goes to the team.</p>
      <button type="button" className="primary" style={{ marginTop: '1rem' }} onClick={generate} disabled={busy}>{busy ? "Preparing…" : "Generate Draft"}</button>
      {error && <p className="error" role="status" style={{ marginTop: '1rem' }}>{error}</p>}
      {result && (
        <>
          <dl className="recommendation">
            <dt>Category</dt><dd>{CATEGORIES[result.category] ?? result.category}</dd>
            <dt>Priority</dt><dd>{PRIORITIES[result.priority as keyof typeof PRIORITIES] ?? result.priority}</dd>
            <dt>Team</dt><dd>{TEAMS[result.team] ?? result.team ?? "—"}</dd>
            <dt>Reason</dt><dd>{result.reason}</dd>
            <dt>Handoff</dt><dd>{result.handoff}</dd>
            {result.reply && <><dt>Proposed Reply</dt><dd>{result.reply}</dd></>}
          </dl>
          <button type="button" className="primary" onClick={() => { onApply(result); onNotice("Draft copied. Review and save when ready."); }}>Use Draft in Review</button>
        </>
      )}
    </section>
  );
}

function Ticket({ request, staff, actor, onSave, onSend, onNotice, isFullView, onClose }: { request: Request | null; staff: boolean; actor: Account; onSave: (c: ReviewPatch) => void; onSend: (t: string) => void; onNotice: (m: string) => void; isFullView?: boolean; onClose?: () => void }) {
  const formRef = useRef<HTMLFormElement>(null);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  useEffect(() => { setIsEditing(false); }, [request?.id]);
  
  if (!request) return <article className="ticket"><p className="empty">Select a request to see its details.</p></article>;
  const { review } = request;
  const isHelpdesk = staff && !actor.team;
  const isTeamStaff = staff && actor.team;

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const changes: any = {};
    for (const [key, value] of data.entries()) changes[key] = String(value);
    if (changes.team && changes.handoff?.trim() && changes.status === "new") changes.status = "assigned";
    setIsEditing(false);
    void onSave(changes);
  }
  
  function handleReply(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = replyRef.current?.value.trim() ?? "";
    if (text) void Promise.resolve(onSend(text)).then(() => { if (replyRef.current) replyRef.current.value = ""; });
  }
  
  function applySuggestion(s: Suggestion) {
    if (!formRef.current || !replyRef.current) return;
    const f = formRef.current.elements as any;
    if (f.category && CATEGORIES[s.category]) f.category.value = s.category;
    if (f.priority && (PRIORITIES as any)[s.priority]) f.priority.value = s.priority;
    if (f.team && TEAMS[s.team]) f.team.value = s.team;
    if (f.handoff && typeof s.handoff === "string") f.handoff.value = s.handoff.slice(0, 600);
    if (typeof s.reply === "string") replyRef.current.value = s.reply.slice(0, 1200);
    f.category?.focus();
  }

  return (
    <article className={`ticket ${isFullView ? 'full-ticket-view' : ''}`} aria-label="Selected request">
      <header className="ticket-head">
        <div className="ticket-meta">
          {isFullView && onClose && <button type="button" onClick={onClose} style={{ marginRight: '1rem', padding: '0.3rem 0.6rem' }}>← Back to Inbox</button>}
          <span>{request.id}</span>
          <span className={`pill pill-${review.status}`}>{STATUSES[review.status as keyof typeof STATUSES] ?? review.status}</span>
        </div>
        <h2>{request.subject}</h2>
        <p className="muted">{request.sender} · {request.channel} · {when(request.receivedAt)}</p>
      </header>

      <div className="ticket-body">
        <section className="request-body">
          <h3>Original report</h3>
          {request.location && <p className="location">📍 {request.location}</p>}
          <p className="original">{request.text}</p>
          {request.attachment && (
            <div style={{ marginTop: '1rem' }}>
              <h4 style={{ fontSize: '0.85rem', marginBottom: '0.5rem', color: 'var(--text-muted)' }}>Attachment</h4>
              <img src={request.attachment} alt="Attachment" style={{ maxWidth: '100%', maxHeight: '300px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }} />
            </div>
          )}
        </section>

        {staff && review.team && review.handoff && (
          <section className="request-body" style={{ background: '#f0fdf4', borderColor: '#bbf7d0' }}>
            <h3>Assigned Work</h3>
            <p className="location" style={{ marginBottom: '0.5rem' }}>👥 {TEAMS[review.team] ?? review.team}</p>
            <p className="original">{review.handoff}</p>
          </section>
        )}
        {!staff && review.team && <p className="owner">Assigned to {TEAMS[review.team] ?? review.team}</p>}

        {isHelpdesk && (review.status === "new" || isEditing) && (
          <>
            <Assistant request={request} onApply={applySuggestion} onNotice={onNotice} />
            <form id="triage-form" ref={formRef} className="review-form" onSubmit={handleSubmit}>
              <h3>Manual Triage</h3>
              <div className="review-fields">
                <label>Category<select name="category" defaultValue={review.category}><option value="">Choose category</option>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label>Priority<select name="priority" defaultValue={review.priority}><option value="">Choose priority</option>{Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label>Assign to team<select name="team" defaultValue={review.team}><option value="">Unassigned</option>{Object.entries(TEAMS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label>Status<select name="status" defaultValue={review.status}>{Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              </div>
              <label>Team Handoff<textarea name="handoff" defaultValue={review.handoff} maxLength={600} rows={3} placeholder="Tell the receiving team what to check or do." /></label>
            </form>
          </>
        )}

        {isHelpdesk && review.status !== "new" && !isEditing && (
          <div className="approved-banner">
            <div>
              <strong>✓ Assignment Approved</strong>
              <span className="muted" style={{ fontSize: '0.9rem' }}>Routed to {TEAMS[review.team] || "no team"}</span>
            </div>
            <button type="button" onClick={() => setIsEditing(true)}>Edit Assignment</button>
          </div>
        )}

        {isTeamStaff && (
          <form id="team-form" ref={formRef} className="review-form" onSubmit={handleSubmit}>
            <h3>Update Resolution</h3>
            <label>Status<select name="status" defaultValue={review.status}><option value="active">In progress</option><option value="resolved">Resolved</option></select></label>
          </form>
        )}

        {staff && (
          <form id="reply-form" className="reply-form" onSubmit={handleReply}>
            <label>Reply to Student<textarea ref={replyRef} maxLength={1200} rows={3} placeholder="Tell the student what happens next..." required /></label>
          </form>
        )}

        <section className="thread">
          <h3>Updates</h3>
          {review.updates.length === 0 && <p className="muted" style={{ fontStyle: 'italic' }}>No updates have been sent.</p>}
          {review.updates.map((u, i) => (
            <article key={i} className="update">
              <p className="row-meta">{u.author} · {when(u.at)}</p>
              <p className="original" style={{ marginTop: '0.2rem' }}>{u.text}</p>
            </article>
          ))}
        </section>
      </div>

      <div className="sticky-actions">
        {isHelpdesk && (review.status === "new" || isEditing) && (
          <>
            {review.status !== "new" && <button type="button" onClick={() => setIsEditing(false)}>Cancel</button>}
            <button type="submit" form="triage-form" className="primary">Approve & Assign</button>
          </>
        )}
        {isTeamStaff && <button type="submit" form="team-form" className="primary">Save Resolution</button>}
        {staff && <button type="submit" form="reply-form" className="primary">Send Update</button>}
      </div>
    </article>
  );
}

function IntakeDialog({ staff, onClose, onSubmit }: { staff: boolean; onClose: () => void; onSubmit: (v: any) => Promise<void> | void }) {
  const dlgRef = useRef<HTMLDialogElement>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { dlgRef.current?.showModal(); }, []);
  async function handle(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isSubmitting) return;
    setError(""); setIsSubmitting(true);
    try {
      const fd = new FormData(e.currentTarget);
      let attachmentData = "";
      const file = fd.get("attachment") as File;
      if (file && file.size > 0) {
        attachmentData = await new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as string); reader.readAsDataURL(file); });
      }
      const values = { reporter: String(fd.get("reporter") ?? "").trim(), subject: String(fd.get("subject") ?? "").trim(), location: String(fd.get("location") ?? "").trim(), text: String(fd.get("message") ?? "").trim(), attachment: attachmentData };
      if (!values.subject || !values.text || (staff && !values.reporter)) { setError("Please fill out all required fields."); setIsSubmitting(false); return; }
      await onSubmit(values);
    } catch (err: any) { setError(err.message || "An error occurred."); setIsSubmitting(false); }
  }
  return (
    <dialog ref={dlgRef} aria-labelledby="intake-title" onClose={onClose}>
      <form onSubmit={handle}>
        <div className="dialog-head"><h2 id="intake-title">{staff ? "Log Walk-in Request" : "New Request"}</h2><button type="button" onClick={onClose} aria-label="Close">×</button></div>
        {staff && <label>Student name<input name="reporter" maxLength={80} required /></label>}
        <label>Subject<input name="subject" maxLength={100} placeholder="e.g. Wi-Fi down in room 217" required /></label>
        <label>Where did this happen?<input name="location" maxLength={120} placeholder="Building or room, if applicable" /></label>
        <label>What happened?<textarea name="message" rows={5} maxLength={2400} required /></label>
        <label>Attachment (optional)<input type="file" name="attachment" accept="image/*" /></label>
        {error && <p className="error">{error}</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', marginTop: '1.5rem' }}>
          <button type="button" onClick={onClose} disabled={isSubmitting}>Cancel</button>
          <button type="submit" className="primary" disabled={isSubmitting}>{isSubmitting ? "Submitting..." : (staff ? "Log Request" : "Submit")}</button>
        </div>
      </form>
    </dialog>
  );
}

// ==========================================
// 4. MAIN APP COMPONENT
// ==========================================
const TOKEN_KEY = "campus-helpdesk-token";
const ACTOR_KEY = "campus-helpdesk-actor";

export default function App() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(TOKEN_KEY));
  const [actor, setActor] = useState<Account | null>(() => {
    const saved = sessionStorage.getItem(ACTOR_KEY);
    return saved ? JSON.parse(saved) : null;
  });
  const [requests, setRequests] = useState<Request[]>([]);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [intakeOpen, setIntakeOpen] = useState(false);
  
  const [viewMode, setViewMode] = useState<"inbox" | "reports">("inbox");

  const staff = actor?.role === "Staff";

  useEffect(() => { api.accounts().then(setAccounts).catch((e) => setError(e.message)); }, []);
  useEffect(() => { if (token) void refresh(); else setRequests([]); }, [token]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(""), 4000); return () => clearTimeout(t); }, [notice]);
  useEffect(() => { if (!token) return; const interval = setInterval(() => { void refresh(); }, 5000); return () => clearInterval(interval); }, [token]);

  async function refresh() {
    if (!token) return;
    try { setRequests(await api.requests(token)); setError(""); } catch (e: any) { setError(e.message); }
  }

  const priorityWeight: Record<string, number> = { high: 3, medium: 2, low: 1, "": 0 };

  const visible = [...requests].filter((r) => {
      if (actor?.team) return r.review.team === actor.team && r.review.status !== "resolved";
      if (actor?.role === "Student") return r.studentId === actor.id;
      return true;
    }).sort((a, b) => {
      const weightA = priorityWeight[a.review.priority] || 0;
      const weightB = priorityWeight[b.review.priority] || 0;
      if (weightA !== weightB) return weightB - weightA; 
      return new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime();
    });

  const selected = visible.find((r) => r.id === pickedId) ?? visible[0] ?? null;

  async function saveReview(changes: ReviewPatch) {
    if (!token || !selected) return;
    if (changes.team && changes.handoff?.trim() && changes.status === "new") changes.status = "assigned";
    if (changes.status === "assigned" && (!changes.team || !changes.handoff?.trim())) { setNotice("Choose a team and write a handoff before assigning."); return; }
    try { await api.saveReview(token, selected.id, changes); await refresh(); setNotice("Triage saved."); } catch (e: any) { setError(e.message); }
  }

  async function sendUpdate(text: string) {
    if (!token || !selected) return;
    try { await api.sendUpdate(token, selected.id, text); await refresh(); setNotice("Update sent."); } catch (e: any) { setError(e.message); }
  }

  async function createRequest(values: any) {
    if (!token) return;
    await api.createRequest(token, values); setIntakeOpen(false); await refresh(); setNotice("Request saved."); 
  }

  function handleSignOut() {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(ACTOR_KEY);
    setToken(null);
    setActor(null);
    setRequests([]);
  }

  if (!actor || !token) return <SignIn accounts={accounts} error={error} onSignIn={(t, a) => {
    sessionStorage.setItem(TOKEN_KEY, t);
    sessionStorage.setItem(ACTOR_KEY, JSON.stringify(a));
    setToken(t);
    setActor(a);
  }} />;

  const openCount = requests.filter((r) => r.review.status !== "resolved").length;
  const overdueCount = requests.filter((r) => staff && getSlaStatus(r.receivedAt, r.review.priority, r.review.firstResponseAt).isOverdue && r.review.status !== "resolved").length;
  const assignedCount = requests.filter((r) => r.review.team).length;

  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand"><span aria-hidden="true">CH</span> Campus Helpdesk</div>
        <nav aria-label="Workspace">
          {staff && !actor.team ? (
            <>
              <button type="button" aria-current={viewMode === "inbox" ? "page" : undefined} onClick={() => { setViewMode("inbox"); setPickedId(null); }}>📥 Inbox (New)</button>
              <button type="button" aria-current={viewMode === "reports" ? "page" : undefined} onClick={() => { setViewMode("reports"); setPickedId(null); }}>📄 All Reports</button>
            </>
          ) : (
            <button type="button" aria-current="page">📄 My Requests</button>
          )}
        </nav>
        <div className="session">
          <div><strong>{actor.name}</strong><small>{actor.role}</small></div>
          <button type="button" onClick={handleSignOut}>Sign out</button>
        </div>
      </aside>

      <main id="main">
        <header className="page-head">
          <div>
            <h1>
              {staff && !actor.team 
                ? (viewMode === "inbox" ? "Triage Inbox" : "All Reports") 
                : (staff ? "My Assignments" : "My Requests")}
            </h1>
            <p>
              {staff && !actor.team 
                ? (viewMode === "inbox" ? "New student requests waiting to be triaged." : "Complete history of all campus requests.") 
                : (staff ? "Tickets assigned to your team." : "Report a campus issue and follow updates.")}
            </p>
          </div>
          {!staff && <button type="button" className="primary" onClick={() => setIntakeOpen(true)}>+ Report Issue</button>}
        </header>

        {staff && !actor.team && viewMode === "inbox" && (
          <div className="dashboard">
            <div className="stat-card"><strong>{openCount}</strong><span>Open</span></div>
            <div className={`stat-card ${overdueCount > 0 ? 'danger' : ''}`}><strong>{overdueCount}</strong><span>Overdue</span></div>
            <div className="stat-card"><strong>{assignedCount}</strong><span>Assigned</span></div>
          </div>
        )}

        <p className="notice" role="status">{notice}</p>
        {error && <p className="error" role="alert">{error}</p>}

        {viewMode === "inbox" && (
          <div className="request-container">
            <p className="count">{visible.length} {staff && !actor.team ? "new requests" : "requests"}</p>
            <RequestList requests={visible} selectedId={selected?.id ?? null} staff={!!staff} onPick={(id) => { setPickedId(id); setViewMode("reports"); }} />
          </div>
        )}

        {viewMode === "reports" && (
          <Ticket
            key={selected?.id ?? "none"}
            request={selected}
            staff={!!staff}
            actor={actor}
            onSave={saveReview}
            onSend={sendUpdate}
            onNotice={setNotice}
            isFullView
            onClose={() => setViewMode("inbox")}
          />
        )}
      </main>

      {!staff && intakeOpen && <IntakeDialog staff={false} onClose={() => setIntakeOpen(false)} onSubmit={createRequest} />}
    </div>
  );
}