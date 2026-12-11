import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AuthScreen from "./AuthScreen.jsx";
import ChatMain from "./ChatMain.jsx";
import AdminDocuments from "./AdminDocuments.jsx";
import { insforge } from "./insforge.js";
import Sidebar from "./Sidebar.jsx";
import { extractPdfPages } from "./pdfIngestion.js";

const MESSAGE_PAGE_SIZE = 50;

function withTimeout(promise, milliseconds, fallback) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(fallback)), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [passwordRecovery, setPasswordRecovery] = useState(() => {
    if (typeof window === "undefined") return false;
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);
    return hash.get("type") === "recovery" || query.get("type") === "recovery";
  });
  const [chats, setChats] = useState([]);
  const [activeId, setActiveId] = useState(() => localStorage.getItem("chat-active-id") || null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [loadingChats, setLoadingChats] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ current: 0, total: 0, fileName: "", page: 0, pageTotal: 0 });
  const [isAdmin, setIsAdmin] = useState(false);
  const [documents, setDocuments] = useState([]);
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const [deletingDocument, setDeletingDocument] = useState("");
  const [view, setView] = useState(() => localStorage.getItem("chat-view") || "chat");
  const [theme, setTheme] = useState(() => {
    if (typeof document === "undefined") return "light";
    return document.cookie.match(/(?:^|; )site_theme_hint=([^;]*)/)?.[1] === "dark" ? "dark" : "light";
  });
  const [themeLoadedFor, setThemeLoadedFor] = useState(null);
  const [themeReady, setThemeReady] = useState(false);
  const [cookieConsent, setCookieConsent] = useState(() => {
    if (typeof document === "undefined") return null;
    return document.cookie.match(/(?:^|; )site_cookie_consent=([^;]*)/)?.[1] || null;
  });
  function saveCookieConsent(value) {
    document.cookie = `site_cookie_consent=${value}; Max-Age=31536000; Path=/; SameSite=Lax`;
    setCookieConsent(value);
  }
  useEffect(() => {
    if (!themeReady) return;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document.documentElement.style.backgroundColor = theme === "dark" ? "#212121" : "#fbfdfc";
    document.cookie = `site_theme_hint=${theme}; Max-Age=31536000; Path=/; SameSite=Lax`;
    document.documentElement.classList.remove("theme-loading");
    document.getElementById("theme-boot-screen")?.remove();
  }, [theme, themeReady]);

  useEffect(() => {
    let mounted = true;
    if (!insforge || !user?.id) {
      setTheme("light");
      setThemeLoadedFor(null);
      setThemeReady(true);
      return () => { mounted = false; };
    }
    setThemeReady(false);
    document.documentElement.classList.add("theme-loading");
    async function loadUserTheme() {
      const { data, error } = await withTimeout(
        insforge.database
          .from("user_preferences")
          .select("theme")
          .eq("user_id", user.id)
          .limit(1),
        5000,
        "La preferencia de tema tardó demasiado en responder"
      );
      if (!mounted) return;
      if (!error) setTheme(data?.[0]?.theme === "dark" ? "dark" : "light");
      setThemeLoadedFor(user.id);
      setThemeReady(true);
    }
    loadUserTheme();
    return () => { mounted = false; };
  }, [user?.id]);

  useEffect(() => {
    if (!insforge || !user?.id || themeLoadedFor !== user.id) return;
    let cancelled = false;
    async function saveUserTheme() {
      const existing = await insforge.database
        .from("user_preferences")
        .select("user_id")
        .eq("user_id", user.id)
        .limit(1);
      if (cancelled || existing.error) return;
      const result = existing.data?.length
        ? await insforge.database.from("user_preferences").update({ theme, updated_at: new Date().toISOString() }).eq("user_id", user.id)
        : await insforge.database.from("user_preferences").insert([{ user_id: user.id, theme }]);
      if (result.error && !cancelled) setError(`No se pudo guardar el tema: ${result.error.message}`);
    }
    saveUserTheme();
    return () => { cancelled = true; };
  }, [theme, themeLoadedFor, user?.id]);
  useEffect(() => { localStorage.setItem("chat-view", view); }, [view]);
  useEffect(() => {
    if (activeId) localStorage.setItem("chat-active-id", activeId);
    else localStorage.removeItem("chat-active-id");
  }, [activeId]);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [loadingActiveMessages, setLoadingActiveMessages] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const sendingRef = useRef(false);
  const requestSequenceRef = useRef(0);

  const activeChat = useMemo(
    () => chats.find((chat) => chat.id === activeId) ?? null,
    [chats, activeId]
  );

  useEffect(() => {
    let mounted = true;
    async function restoreSession() {
      if (!insforge) {
        setAuthLoading(false);
        return;
      }
      try {
        const { data, error: authError } = await withTimeout(
          insforge.auth.getCurrentUser(),
          10000,
          "La sesión tardó demasiado en responder"
        );
        if (authError) throw authError;
        if (mounted) setUser(data?.user ?? null);
      } catch {
        if (mounted) setUser(null);
      } finally {
        if (mounted) setAuthLoading(false);
      }
    }
    restoreSession();
    const recoveryListener = insforge?.auth?.onAuthStateChange?.((event) => {
      if (!mounted) return;
      if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true);
      if (event === "SIGNED_OUT" && passwordRecovery) setPasswordRecovery(false);
    });
    return () => {
      mounted = false;
      recoveryListener?.data?.subscription?.unsubscribe?.();
    };
  }, []);

  const loadChats = useCallback(async () => {
    if (!insforge || !user) return;
    setLoadingChats(true);
    setError("");
    try {
      const { data, error: queryError } = await withTimeout(
        insforge.database
          .from("conversations")
          .select("id, title, created_at, updated_at")
          .order("updated_at", { ascending: false })
          .limit(50),
        10000,
        "Las conversaciones tardaron demasiado en responder"
      );
      if (queryError) throw queryError;
      const conversations = data ?? [];
      setChats(conversations.map((chat) => ({ ...chat, messages: [] })));
      setActiveId((current) =>
        conversations.some((chat) => chat.id === current)
          ? current
          : null
      );
    } catch (queryError) {
      setError(`No se pudieron cargar las conversaciones: ${queryError.message}`);
    } finally {
      setLoadingChats(false);
    }
  }, [user]);

  const loadDocuments = useCallback(async () => {
    if (!insforge || !user || !isAdmin) return;
    const rows = [];
    let offset = 0;
    let queryError = null;
    do {
      const result = await insforge.database
        .from("documents")
        .select("source, created_at")
        .order("created_at", { ascending: false })
        .range(offset, offset + 999);
      if (result.error) { queryError = result.error; break; }
      rows.push(...(result.data ?? []));
      offset += 1000;
      if ((result.data ?? []).length < 1000) break;
    } while (true);
    if (queryError) {
      setError(`No se pudieron cargar los documentos: ${queryError.message}`);
    } else {
      const grouped = new Map();
      for (const row of rows) {
        const current = grouped.get(row.source) ?? { source: row.source, chunks: 0, created_at: row.created_at };
        current.chunks += 1;
        grouped.set(row.source, current);
      }
      setDocuments([...grouped.values()]);
    }
  }, [user, isAdmin]);

  useEffect(() => { loadDocuments(); }, [loadDocuments]);

  useEffect(() => {
    let mounted = true;
    async function checkAdmin() {
      setIsAdmin(false);
      if (!insforge || !user) return;
      const { data, error: queryError } = await insforge.database
        .from("app_admins")
        .select("user_id")
        .eq("user_id", user.id)
        .limit(1);
      if (mounted) setIsAdmin(!queryError && Boolean(data?.length));
    }
    checkAdmin();
    return () => { mounted = false; };
  }, [user]);

  useEffect(() => {
    if (user) loadChats();
    else {
      setChats([]);
      setActiveId(null);
    }
  }, [user, loadChats]);

  useEffect(() => {
    let mounted = true;
    async function loadMessages() {
      if (!insforge || !activeId) { setLoadingActiveMessages(false); return; }
      setLoadingActiveMessages(true);
      setHasOlderMessages(false);
      const { data, error: queryError } = await insforge.database
        .from("messages")
        .select("id, role, content, created_at")
        .eq("conversation_id", activeId)
        .order("created_at", { ascending: false })
        .limit(MESSAGE_PAGE_SIZE);
      if (!mounted) return;
      if (queryError) {
        setError(`No se pudieron cargar los mensajes: ${queryError.message}`);
        setLoadingActiveMessages(false);
        return;
      }
      const recentMessages = data ?? [];
      setHasOlderMessages(recentMessages.length === MESSAGE_PAGE_SIZE);
      setChats((current) =>
        current.map((chat) =>
          chat.id === activeId
            ? {
                ...chat,
                messages: [...recentMessages].reverse().map((message) => ({
                  id: message.id,
                  role: message.role,
                  text: message.content,
                  created_at: message.created_at,
                })),
              }
            : chat
        )
      );
      setLoadingActiveMessages(false);
    }
    loadMessages();
    return () => {
      mounted = false;
    };
  }, [activeId]);

  async function loadOlderMessages() {
    if (!insforge || !activeChat || !hasOlderMessages || loadingOlderMessages) return 0;
    const oldestMessage = activeChat.messages[0];
    if (!oldestMessage?.created_at) return 0;
    setLoadingOlderMessages(true);
    setError("");
    try {
      const { data, error: queryError } = await insforge.database
        .from("messages")
        .select("id, role, content, created_at")
        .eq("conversation_id", activeChat.id)
        .lt("created_at", oldestMessage.created_at)
        .order("created_at", { ascending: false })
        .limit(MESSAGE_PAGE_SIZE);
      if (queryError) throw queryError;
      const olderMessages = data ?? [];
      setChats((current) => current.map((chat) =>
        chat.id === activeChat.id
          ? {
              ...chat,
              messages: [
                ...[...olderMessages].reverse().map((message) => ({
                  id: message.id,
                  role: message.role,
                  text: message.content,
                  created_at: message.created_at,
                })),
                ...chat.messages,
              ],
            }
          : chat
      ));
      setHasOlderMessages(olderMessages.length === MESSAGE_PAGE_SIZE);
      return olderMessages.length;
    } catch (queryError) {
      setError(`No se pudieron cargar mensajes anteriores: ${queryError.message}`);
      return 0;
    } finally {
      setLoadingOlderMessages(false);
    }
  }

  function createChat() {
    requestSequenceRef.current += 1;
    sendingRef.current = false;
    setSendingMessage(false);
    setActiveId(null);
    setHasOlderMessages(false);
    setPrompt("");
    setNotice("");
    setError("");
    setSidebarOpen(false);
  }

  function selectChat(id) {
    requestSequenceRef.current += 1;
    sendingRef.current = false;
    setSendingMessage(false);
    setActiveId(id);
    setPrompt("");
    setNotice("");
    setError("");
    setSidebarOpen(false);
  }



  async function sendMessage() {
    const text = prompt.trim();
    if (sendingRef.current || !text || !insforge || !user) return;
    sendingRef.current = true;
    const requestId = ++requestSequenceRef.current;
    setSendingMessage(true);
    setError("");
    setNotice("");
    try {
      let conversation = activeChat;
      if (!conversation) {
        const { data, error: insertError } = await insforge.database
          .from("conversations")
          .insert([{ title: text.slice(0, 48) }])
          .select("id, title, created_at, updated_at")
          .single();
        if (insertError) throw insertError;
        conversation = { ...data, messages: [] };
        setChats((current) => [conversation, ...current]);
      }

      const { data, error: insertError } = await insforge.database
        .from("messages")
        .insert([{ conversation_id: conversation.id, role: "user", content: text }])
        .select("id, role, content, created_at")
        .single();
      if (insertError) throw insertError;

      setChats((current) =>
        current.map((chat) =>
          chat.id === conversation.id
            ? {
                ...chat,
                messages: [...chat.messages, {
                  id: data.id,
                  role: data.role,
                  text: data.content,
                  created_at: data.created_at,
                }],
              }
            : chat
        )
      );
      setActiveId(conversation.id);
      setPrompt("");

      const { error: touchError } = await insforge.database
        .from("conversations")
        .update({ title: conversation.title })
        .eq("id", conversation.id);
      if (touchError) throw touchError;

      const { data: ragResult, error: ragError } = await insforge.functions.invoke("ask", {
        body: { question: text, clientRequestId: requestId },
      });
      if (ragError) throw ragError;
      if (requestId !== requestSequenceRef.current) return;

      const citations = (ragResult?.sources ?? [])
        .map((item) => {
          const pages = item.pages ? ` — página${String(item.pages).includes("-") ? "s" : ""} ${item.pages}` : "";
          const sourceLabel = item.candidate || String(item.source || "").replace(/\.pdf$/i, "").replaceAll("__", " — ").replaceAll("_", " ");
          return item.score == null ? `- ${sourceLabel}${pages}` : `- ${sourceLabel}${pages} (${item.score})`;
        })
        .join("\n");
      const assistantText = citations
        ? `${ragResult.answer}\n\nFuentes:\n${citations}`
        : ragResult?.answer || "no tengo esa información en mis documentos";
      const { data: assistantMessage, error: assistantError } = await insforge.database
        .from("messages")
        .insert([{
          conversation_id: conversation.id,
          role: "assistant",
          content: assistantText,
        }])
        .select("id, role, content, created_at")
        .single();
      if (assistantError) throw assistantError;

      setChats((current) =>
        current.map((chat) =>
          chat.id === conversation.id
            ? {
                ...chat,
                updated_at: new Date().toISOString(),
                messages: [...chat.messages, {
                  id: assistantMessage.id,
                  role: assistantMessage.role,
                  text: assistantMessage.content,
                  created_at: assistantMessage.created_at,
                }],
              }
            : chat
        )
      );
      setNotice("");
      setChats((current) => [...current].sort((a, b) =>
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      ));
    } catch (sendError) {
      if (requestId === requestSequenceRef.current) {
        const errorDetail = sendError?.message
          || sendError?.detail
          || sendError?.error
          || sendError?.data?.detail
          || sendError?.data?.error
          || (typeof sendError === "string" ? sendError : "Error desconocido al consultar el asistente");
        setError(`El mensaje quedó guardado, pero no se pudo generar la respuesta: ${errorDetail}`);
      }
    } finally {
      if (requestId === requestSequenceRef.current) {
        sendingRef.current = false;
        setSendingMessage(false);
      }
    }
  }

  async function uploadPdf(files) {
    if (!insforge || !user || uploading) return;
    const selectedFiles = Array.isArray(files) ? files : [files];
    setUploading(true);
    setUploadProgress({ current: 0, total: selectedFiles.length, fileName: "" });
    setError("");
    const completed = [];
    const failed = [];
    for (let index = 0; index < selectedFiles.length; index += 1) {
      const file = selectedFiles[index];
      setUploadProgress({ current: index + 1, total: selectedFiles.length, fileName: file.name, page: 0, pageTotal: 0 });
      setNotice(`Procesando documento ${index + 1} de ${selectedFiles.length}: ${file.name}…`);
      let documentId = "";
      let extractedPages = [];
      try {
        documentId = crypto.randomUUID();
        let chunks = 0;
        extractedPages = await extractPdfPages(file, {
          onProgress: (pageNum, total) => {
            setUploadProgress((progress) => ({ ...progress, page: pageNum, pageTotal: total }));
            setNotice(`Procesando ${file.name}: página ${pageNum} de ${total}…`);
          },
          onOcrPage: async (image, pageNum) => {
            const ocrForm = new FormData();
            ocrForm.append("file", image, `${file.name}-page-${pageNum}.jpg`);
            let lastError;
            // OCR.space puede tardar más en páginas escaneadas o con tablas.
            // El proxy tiene un margen de 55 s; el cliente debe esperar un
            // poco más para no cancelar una petición que sigue trabajando.
            for (let attempt = 0; attempt < 3; attempt += 1) {
              const token = await insforge.auth.getAccessToken();
              const { data, error } = await withTimeout(
              fetch("/api/ocr-page", { method: "POST", headers: { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY || "" }, body: ocrForm }).then(async (response) => { const data = await response.json().catch(() => ({})); return { data, error: response.ok ? null : new Error(data?.detail || data?.error || `OCR proxy HTTP ${response.status}`) }; }),
                20_000,
                "No se pudo crear el trabajo OCR",
              );
              if (!error && data?.jobId) {
                for (let poll = 0; poll < 120; poll += 1) {
                  await new Promise((resolve) => setTimeout(resolve, 2500));
                  const token = await insforge.auth.getAccessToken();
                  const statusResult = await fetch("/api/ocr-page", { method: "POST", headers: { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY || "", "Content-Type": "application/json" }, body: JSON.stringify({ job_id: data.jobId }) }).then(async (response) => { const data = await response.json().catch(() => ({})); return { data, error: response.ok ? null : new Error(data?.detail || data?.error || `OCR status HTTP ${response.status}`) }; });
                  if (statusResult.error) throw statusResult.error;
                  if (statusResult.data?.status === "completed") return statusResult.data.text || "";
                  if (statusResult.data?.status === "failed") throw new Error(statusResult.data.error || "OCR cloud failed");
                  setNotice(`OCR cloud procesando ${file.name}: página ${pageNum}…`);
                }
                throw new Error("El trabajo OCR cloud excedió el tiempo máximo permitido");
              }
              if (!error && data?.text != null) return data.text;
              lastError = error;
              const status = Number(error?.statusCode ?? error?.status ?? error?.code);
              if (status === 401) await insforge.auth.getCurrentUser();
              if (attempt < 2) {
                const retryNumber = attempt + 2;
                setNotice(`Reintentando OCR de ${file.name}: página ${pageNum} (${retryNumber}/3)…`);
                await new Promise((resolve) => setTimeout(resolve, 2500 * retryNumber));
              }
            }
            throw lastError || new Error(`No se pudo leer la página ${pageNum} con OCR`);
          },
        });
        for (let pageIndex = 0; pageIndex < extractedPages.length; pageIndex += 1) {
          const page = extractedPages[pageIndex];
          let lastError;
          for (let attempt = 0; attempt < 3; attempt += 1) {
            const { data, error } = await withTimeout(
              insforge.functions.invoke("ingest-pdf", { body: {
                document_id: documentId, source: file.name, text: page.text,
                page_start: page.pageStart, page_end: page.pageEnd, chunk_index_offset: pageIndex,
              } }),
              28_000,
              "Ingest request timed out",
            );
            if (!error) {
              chunks += Number(data?.chunksInserted) || 0;
              lastError = null;
              break;
            }
            lastError = error;
            const status = Number(error?.statusCode ?? error?.status ?? error?.code);
            if (status === 401) await insforge.auth.getCurrentUser();
            if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
          }
          if (lastError) throw lastError;
        }
        completed.push(`${file.name} (${chunks} fragmentos)`);
      } catch (uploadError) {
        // Edge functions can finish OCR/embedding after the SDK's 30-second
        // request window closes. Confirm the durable database result before
        // showing a failure, so users do not retry and create duplicates.
        let recovered = false;
        for (let attempt = 0; attempt < 12 && !recovered; attempt += 1) {
          if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 5000));
          const { data: indexedRows } = await insforge.database
            .from("documents")
            .select("page_start")
            .eq("document_id", documentId)
            .eq("source", file.name)
            .limit(10000);
          const indexedPages = new Set((indexedRows ?? []).map((row) => Number(row.page_start)).filter(Number.isInteger));
          const allPagesIndexed = extractedPages.length > 0 && extractedPages.every((page) => indexedPages.has(page.pageStart));
          if (allPagesIndexed) {
            completed.push(`${file.name} (procesado en segundo plano)`);
            recovered = true;
          }
        }
        if (!recovered) failed.push(`${file.name}: ${uploadError.message || "No se pudo confirmar el procesamiento"}`);
      }
    }
    await loadDocuments();
    setUploadProgress({ current: selectedFiles.length, total: selectedFiles.length, fileName: "Completado" });
    setUploading(false);
    if (failed.length) {
      setError(`No se pudieron procesar ${failed.length} archivo(s): ${failed.join("; ")}`);
    }
    setNotice(`${completed.length} de ${selectedFiles.length} documento(s) procesado(s).${completed.length ? ` ${completed.join(", ")}.` : ""}`);
  }

  async function deleteDocument(source) {
    if (!insforge || !source || deletingDocument) return;
    if (!window.confirm(`¿Eliminar "${source}" y todos sus fragmentos?`)) return;
    setDeletingDocument(source);
    setError("");
    const { error: deleteError } = await insforge.database.from("documents").delete().eq("source", source);
    if (deleteError) setError(`No se pudo eliminar el documento: ${deleteError.message}`);
    else setNotice(`Documento eliminado: ${source}`);
    await loadDocuments();
    setDeletingDocument("");
  }

  async function signOut() {
    if (insforge) await insforge.auth.signOut();
    setUser(null);
    setPrompt("");
  }

  if (authLoading || (user && !themeReady && !passwordRecovery)) {
    return <main className="auth-screen" aria-busy="true" />;
  }
  if (!user || passwordRecovery) return <AuthScreen onAuthenticated={(authenticatedUser) => { setPasswordRecovery(false); setUser(authenticatedUser); }} />;

  return (
    <div className={`app${sidebarHidden ? " sidebar-hidden" : ""}`}>
      <Sidebar
        chats={chats}
        activeId={activeId}
        open={sidebarOpen}
        user={user}
        isAdmin={isAdmin}
        onNewChat={() => { setNotice(""); setError(""); setView("chat"); createChat(); }}
        onSelectChat={(id) => { setNotice(""); setError(""); setView("chat"); selectChat(id); }}
        theme={theme}
        onToggleTheme={() => setTheme((current) => current === "light" ? "dark" : "light")}
        onClose={() => setSidebarOpen(false)}
        onSignOut={signOut}
        onOpenDocuments={() => { setView("documents"); loadDocuments(); }}
      />
      <div
        className={`overlay${sidebarOpen ? " show" : ""}`}
        onClick={() => setSidebarOpen(false)}
      />
      {view === "documents" ? <AdminDocuments
        documents={documents}
        uploading={uploading}
        uploadProgress={uploadProgress}
        notice={notice}
        error={error}
        deletingDocument={deletingDocument}
        onUploadPdf={uploadPdf}
        onDeleteDocument={deleteDocument}
        onBack={() => { setNotice(""); setError(""); setView("chat"); }}
      /> : <ChatMain
        chat={activeChat}
        prompt={prompt}
        notice={notice}
        error={error}
        loading={loadingChats}
        sendingMessage={sendingMessage}
        uploading={uploading}
        isAdmin={isAdmin}
        user={user}
        hasOlderMessages={hasOlderMessages}
        loadingOlderMessages={loadingOlderMessages}
        loadingActiveMessages={loadingActiveMessages}
        onLoadOlderMessages={loadOlderMessages}
        onPromptChange={setPrompt}
        onSubmit={sendMessage}
        onUploadPdf={uploadPdf}
        documents={documents}
        documentsOpen={documentsOpen}
        onToggleDocuments={() => setView("documents")}
        onDeleteDocument={deleteDocument}
        deletingDocument={deletingDocument}
        onOpenSidebar={() => {
          if (window.matchMedia("(max-width: 860px)").matches) {
            setSidebarOpen((open) => !open);
          } else {
            setSidebarOpen(false);
            setSidebarHidden((hidden) => !hidden);
          }
        }}
      />}
      {!cookieConsent && <aside className="cookie-banner" role="dialog" aria-label="Preferencias de cookies">
        <div>
          <strong>Privacidad y cookies</strong>
          <p>Usamos cookies técnicas necesarias para iniciar sesión y recordar preferencias básicas. El asistente es público para consultas; la carga y gestión de documentos está reservada a administradores. No utilizamos cookies publicitarias.</p>
          <a href="/privacidad.html" target="_blank" rel="noreferrer">Conoce cómo protegemos tus datos</a>
        </div>
        <div className="cookie-actions">
          <button type="button" className="button secondary" onClick={() => saveCookieConsent("necessary")}>Solo necesarias</button>
          <button type="button" className="button primary" onClick={() => saveCookieConsent("accepted")}>Aceptar</button>
        </div>
      </aside>}
    </div>
  );
}
