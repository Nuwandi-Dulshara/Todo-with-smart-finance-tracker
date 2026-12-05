import { useState, type FormEvent } from "react";
import { Mic, Plus, Send } from "lucide-react";
import { Feedback, Field, Header, Pagination } from "../workspace";
import { aiRequest, human, useOperation, useResource, type Action, type Page } from "../workspaceData";

type Message = { id: number; role: string; content: string; action?: Action; status?: string };
type Conversation = { id: number; name: string };
type Thread = Conversation & { messages: Message[]; has_older: boolean };
type SpeechResult = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type Speech = {
  lang: string;
  processLocally?: boolean;
  onresult: ((event: SpeechResult) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
};

const prompts = [
  "Show my overdue tasks", "How much did I spend this month?",
  "Show my upcoming bills", "Show my available time tomorrow",
  "Summarise my productivity this week",
];
const browser = window as Window & { SpeechRecognition?: new () => Speech; webkitSpeechRecognition?: new () => Speech };
const SpeechRecognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;

export default function AIAssistant() {
  const [conversationId, setConversationId] = useState<number>();
  const [revision, setRevision] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [messagePage, setMessagePage] = useState(1);
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState<File>();
  const [speechError, setSpeechError] = useState("");
  const [listening, setListening] = useState(false);
  const [rename, setRename] = useState<string | null>(null);
  const list = useResource<Page<Conversation>>(`/conversations?page=${historyPage}&size=10`, revision);
  const selected = conversationId ?? list.data?.items[0]?.id;
  const thread = useResource<Thread>(selected ? `/conversations/${selected}?page=${messagePage}` : "", revision);
  const operation = useOperation();

  function refresh() {
    setRevision(value => value + 1);
  }

  function open(id: number) {
    setConversationId(id);
    setMessagePage(1);
    setRename(null);
  }

  async function newConversation(name: string) {
    const result = await aiRequest<Conversation>("/conversations", "POST", { name });
    setHistoryPage(1);
    open(result.id);
    return result.id;
  }

  function send(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    void operation.run(async () => {
      const content = draft.trim();
      if (attachment && attachment.size > 12_000) throw new Error("Choose a text attachment under 12 KB.");
      const text = attachment ? await attachment.text() : "";
      const id = selected ?? await newConversation(content.slice(0, 100));
      try {
        await aiRequest(`/conversations/${id}/messages`, "POST", {
          content, attachment_text: text, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
        setDraft("");
        setAttachment(undefined);
        setMessagePage(1);
      } finally {
        refresh();
      }
    });
  }

  function dictate() {
    if (!SpeechRecognition) return;
    setSpeechError("");
    const speech = new SpeechRecognition();
    if (!("processLocally" in speech)) {
      setSpeechError("This browser does not support on-device voice input.");
      return;
    }
    speech.processLocally = true;
    speech.lang = navigator.language;
    speech.onresult = event => {
      const text = event.results[0]?.[0]?.transcript;
      if (text) setDraft(value => `${value} ${text}`.trim().slice(0, 4500));
    };
    speech.onerror = () => setSpeechError("Voice input could not start. Check browser microphone permissions.");
    speech.onend = () => setListening(false);
    try {
      speech.start();
      setListening(true);
    } catch {
      setSpeechError("Voice input is unavailable in this browser session.");
    }
  }

  return <section className="ai-workspace">
    <Header title="AI Assistant">
      <button className="ai-primary" disabled={operation.pending} onClick={() => void operation.run(async () => {
        await newConversation("New conversation");
        refresh();
      })}><Plus size={16} />New Conversation</button>
    </Header>
    <Feedback error={operation.error || speechError} loading={operation.pending} notice={operation.notice} />
    <div className="ai-chat-layout">
      <aside className="ai-panel ai-stack ai-conversations" aria-label="Conversation history">
        <h2>Conversations</h2>
        <Feedback error={list.error} loading={list.loading} />
        {list.data?.items.length === 0 && <p className="ai-empty">Your conversations will appear here.</p>}
        {list.data?.items.map(item => <button key={item.id} aria-current={selected === item.id}
          disabled={operation.pending} onClick={() => open(item.id)}>{item.name}</button>)}
        {list.data && list.data.total > list.data.size && <Pagination page={historyPage} total={list.data.total} size={list.data.size} select={setHistoryPage} />}
      </aside>
      <section className="ai-panel ai-stack ai-chat">
        <div className="ai-heading">
          <h2>{thread.data?.name ?? "Ask about your workspace"}</h2>
          {selected && <div className="ai-actions">
            <button disabled={operation.pending || !thread.data} onClick={() => setRename(thread.data?.name ?? "")}>Rename</button>
            <button className="ai-danger" disabled={operation.pending} onClick={() => {
              if (window.confirm("Delete this conversation and all its messages?")) void operation.run(async () => {
                await aiRequest(`/conversations/${selected}`, "DELETE");
                setConversationId(undefined);
                setHistoryPage(1);
                setMessagePage(1);
                setRename(null);
                refresh();
              }, "Conversation deleted.");
            }}>Delete</button>
          </div>}
        </div>
        <div className="ai-stack ai-thread">
          {rename !== null && <form className="ai-actions" onSubmit={event => {
            event.preventDefault();
            void operation.run(async () => {
              await aiRequest(`/conversations/${selected}`, "PATCH", { name: rename });
              setRename(null);
              refresh();
            }, "Conversation renamed.");
          }}>
            <Field name="Conversation name"><input value={rename} required maxLength={120} onChange={event => setRename(event.target.value)} /></Field>
            <button disabled={operation.pending}>Save</button><button type="button" onClick={() => setRename(null)}>Cancel</button>
          </form>}
          <Feedback error={thread.error} loading={thread.loading} />
          {!thread.loading && !thread.data?.messages.length && <div className="ai-stack">
            <p className="ai-muted">Choose a prompt or write your own message.</p>
            <div className="ai-actions">{prompts.map(prompt => <button key={prompt} onClick={() => setDraft(prompt)}>{prompt}</button>)}</div>
          </div>}
          {(thread.data?.has_older || messagePage > 1) && <div className="ai-actions">
            <button disabled={messagePage === 1} onClick={() => setMessagePage(value => value - 1)}>Newer messages</button>
            <button disabled={!thread.data?.has_older} onClick={() => setMessagePage(value => value + 1)}>Older messages</button>
          </div>}
          {thread.data?.messages.map(message => <article key={message.id} className={`ai-panel ai-message ai-stack ${message.role}`}>
            <strong>{message.role === "assistant" ? "Assistant" : "You"}</strong>
            <p>{message.content}</p>
            {message.action && <div className="ai-stack">
              <strong>Proposed record change · {message.status}</strong>
              <span>{human(message.action.kind)} {message.action.record_id ? `#${message.action.record_id}` : ""}</span>
              <pre>{JSON.stringify(message.action.fields, null, 2)}</pre>
              {message.status === "Pending" && <div className="ai-actions">
                {[true, false].map(confirm => <button key={String(confirm)} disabled={operation.pending}
                  className={confirm ? "ai-primary" : ""} onClick={() => {
                    void operation.run(async () => {
                      await aiRequest(`/messages/${message.id}/confirm`, "POST", { confirm });
                      refresh();
                    }, confirm ? "Record change applied." : "Proposed change dismissed.");
                  }}>{confirm ? "Confirm change" : "Dismiss"}</button>)}
              </div>}
            </div>}
          </article>)}
        </div>
        <form className="ai-compose ai-stack" onSubmit={send}>
          <Field name="Message"><textarea rows={3} maxLength={4500} required value={draft} onChange={event => setDraft(event.target.value)} /></Field>
          <div className="ai-actions">
            <label className="ai-field"><span>Attach text</span><input key={attachment ? "selected" : "empty"} className="ai-file" type="file" accept=".txt,.md,.csv,.json,text/*" onChange={event => setAttachment(event.target.files?.[0])} /></label>
            {attachment && <button type="button" onClick={() => setAttachment(undefined)}>Remove {attachment.name}</button>}
            {SpeechRecognition && <button type="button" onClick={dictate} disabled={listening}><Mic size={16} />{listening ? "Listening…" : "Voice input"}</button>}
            <button className="ai-primary" disabled={operation.pending || !draft.trim()}><Send size={16} />Send</button>
          </div>
        </form>
      </section>
    </div>
  </section>;
}
