import { useRef } from "react";
import { ArrowLeftIcon, PlusIcon } from "./icons.jsx";

export default function AdminDocuments({ documents, uploading, uploadProgress, notice, error, deletingDocument, onUploadPdf, onDeleteDocument, onBack }) {
  const inputRef = useRef(null);
  return (
    <main className="main admin-page" aria-labelledby="admin-page-title">
      <header className="topbar">
        <button className="icon-btn" type="button" onClick={onBack} aria-label="Volver al chat" title="Volver al chat"><ArrowLeftIcon /></button>
        <span className="topbar-title">Administración documental</span>
      </header>
      <section className="admin-content">
        <div className="admin-hero">
          <div className="admin-intro">
            <span className="admin-kicker">Base de conocimiento</span>
            <h1 id="admin-page-title">Archivos del asistente</h1>
            <p>Administra los planes documentales que utiliza el asistente para responder consultas con fuentes verificables.</p>
          </div>
          <div className="admin-summary" aria-label="Resumen de documentos">
            <strong>{documents.length}</strong>
            <span>{documents.length === 1 ? "documento activo" : "documentos activos"}</span>
          </div>
        </div>
        <div className="admin-toolbar">
          <input ref={inputRef} hidden multiple type="file" accept="application/pdf,.pdf" onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) onUploadPdf(files); }} />
          <div>
            <strong>Cargar nuevos documentos</strong>
            <small>Selecciona uno o varios archivos PDF para indexarlos.</small>
          </div>
          <button className="upload-primary" type="button" disabled={uploading} onClick={() => inputRef.current?.click()}>
            <PlusIcon />
            {uploading ? "Procesando documentos…" : "Subir documentos PDF"}
          </button>
        </div>
        <div className="admin-feedback" aria-live="polite">
          {uploading && uploadProgress.total > 0 && (
            <div className="upload-progress" role="status" aria-live="polite">
              <div className="upload-progress-heading">
                <span>Documento {uploadProgress.current} de {uploadProgress.total}</span>
                <strong>{uploadProgress.pageTotal ? `${uploadProgress.page} / ${uploadProgress.pageTotal} páginas` : "Preparando…"}</strong>
              </div>
              <div className="upload-progress-track"><div className="upload-progress-bar" style={{ width: `${uploadProgress.pageTotal ? Math.max(1, (uploadProgress.page / uploadProgress.pageTotal) * 100) : 2}%` }} /></div>
              <small>{uploadProgress.fileName}</small>
            </div>
          )}
          {notice && <p className="admin-status" role="status">{notice}</p>}
          {error && <p className="admin-status error" role="alert">{error}</p>}
        </div>
        <div className="admin-documents-card">
          <div className="admin-card-heading"><div><strong>Documentos indexados</strong><small>Disponibles para las consultas del asistente</small></div><span>{documents.length} {documents.length === 1 ? "archivo" : "archivos"}</span></div>
          {documents.length === 0 ? <div className="admin-empty-state"><strong>Aún no hay documentos indexados</strong><p>Sube los planes de trabajo en PDF para crear la base documental.</p></div> : <div className="admin-document-list">
            {documents.map((document) => <div className="admin-document-row" key={document.source}>
              <div className="admin-document-name"><span className="document-type">PDF</span><div><strong title={document.source}>{document.source}</strong><small>{document.chunks} fragmentos indexados</small></div></div>
              <button className="delete-document" type="button" disabled={deletingDocument === document.source} onClick={() => onDeleteDocument(document.source)}>{deletingDocument === document.source ? "Eliminando…" : "Eliminar"}</button>
            </div>)}
          </div>}
        </div>
      </section>
    </main>
  );
}
