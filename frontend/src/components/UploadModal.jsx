import React, { useState, useRef, useEffect } from 'react'
import './UploadModal.css'

const CONTRACT_TYPES = [
  'Statement of Work (SOW)',
  'Master Services Agreement (MSA)',
  'Software-as-a-Service (SaaS)',
  'Data Protection & Privacy (DPA / NDA)',
  'Commercial Contract',
  'SEC / Regulatory Filing'
]

const ACCEPTED_EXTENSIONS = ['.docx', '.pdf', '.txt', '.md']

function formatFileSize(bytes) {
  if (!bytes || bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

function cleanTitleFromFilename(name) {
  if (!name) return ''
  const stem = name.replace(/\.[^/.]+$/, '')
  return stem
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

export default function UploadModal({ isOpen, onClose, onContractIngested }) {
  const [file, setFile] = useState(null)
  const [dragActive, setDragActive] = useState(false)
  const [title, setTitle] = useState('')
  const [counterparty, setCounterparty] = useState('')
  const [contractType, setContractType] = useState('Statement of Work (SOW)')
  const [isUploading, setIsUploading] = useState(false)
  const [uploadStep, setUploadStep] = useState('')
  const [error, setError] = useState(null)
  const [ingestedResult, setIngestedResult] = useState(null)

  const fileInputRef = useRef(null)

  // Reset form when modal opens or closes
  useEffect(() => {
    if (!isOpen) {
      setFile(null)
      setDragActive(false)
      setTitle('')
      setCounterparty('')
      setContractType('Statement of Work (SOW)')
      setIsUploading(false)
      setUploadStep('')
      setError(null)
      setIngestedResult(null)
    }
  }, [isOpen])

  // ESC key listener to close modal
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape' && isOpen && !isUploading) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isUploading, onClose])

  if (!isOpen) return null

  const validateAndSetFile = (selectedFile) => {
    if (!selectedFile) return
    setError(null)
    const suffix = '.' + selectedFile.name.split('.').pop().toLowerCase()
    if (!ACCEPTED_EXTENSIONS.includes(suffix)) {
      setError(`Unsupported file type (${suffix}). Please upload a .docx, .pdf, .txt, or .md file.`)
      return
    }
    if (selectedFile.size > 30 * 1024 * 1024) {
      setError('File size exceeds the 30MB maximum limit.')
      return
    }
    setFile(selectedFile)
    if (!title.trim()) {
      setTitle(cleanTitleFromFilename(selectedFile.name))
    }
  }

  const handleDrag = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true)
    } else if (e.type === 'dragleave') {
      setDragActive(false)
    }
  }

  const handleDrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      validateAndSetFile(e.dataTransfer.files[0])
    }
  }

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      validateAndSetFile(e.target.files[0])
    }
  }

  const handleRemoveFile = () => {
    setFile(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!file) {
      setError('Please select or drop a contract document to ingest.')
      return
    }

    try {
      setIsUploading(true)
      setError(null)
      setUploadStep('Extracting document sections & clauses...')

      const formData = new FormData()
      formData.append('file', file)
      formData.append('title', title.trim() || cleanTitleFromFilename(file.name))
      formData.append('counterparty', counterparty.trim() || 'Pending Review')
      formData.append('contract_type', contractType)

      // Advance visual state
      const timer = setTimeout(() => {
        setUploadStep('Registering baseline v1.0 & indexing into ChromaDB...')
      }, 700)

      const res = await fetch('/api/contracts/upload', {
        method: 'POST',
        body: formData,
      })

      clearTimeout(timer)

      if (!res.ok) {
        let errDetail = 'Failed to ingest contract.'
        try {
          const errData = await res.json()
          if (errData && errData.detail) errDetail = errData.detail
        } catch {
          errDetail = `HTTP ${res.status}: ${res.statusText}`
        }
        throw new Error(errDetail)
      }

      const data = await res.json()
      setIngestedResult(data)
    } catch (err) {
      console.error('[UploadModal] Error uploading contract:', err)
      setError(err.message || 'An unexpected error occurred during ingestion.')
    } finally {
      setIsUploading(false)
    }
  }

  const handleResetForAnother = () => {
    setFile(null)
    setTitle('')
    setCounterparty('')
    setContractType('Statement of Work (SOW)')
    setError(null)
    setIngestedResult(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleOpenContract = () => {
    if (ingestedResult && ingestedResult.contract_id) {
      onContractIngested(ingestedResult.contract_id)
    }
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isUploading) onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ingest-modal-title"
    >
      <div className="ingest-modal-container">
        {/* Header */}
        <div className="ingest-modal-header">
          <div className="ingest-header-meta">
            <span className="ingest-header-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="12" y1="18" x2="12" y2="12" />
                <line x1="9" y1="15" x2="12" y2="12" />
                <line x1="15" y1="15" x2="12" y2="12" />
              </svg>
            </span>
            <div>
              <h2 id="ingest-modal-title" className="ingest-modal-title">
                {ingestedResult ? 'Document Ingestion Complete' : 'Ingest Contract Document'}
              </h2>
              <p className="ingest-modal-subtitle">
                {ingestedResult
                  ? 'Baseline v1.0 successfully registered and vectorized into ChromaDB.'
                  : 'Upload an agreement (.docx, .pdf, .txt, .md) to register baseline v1.0 and enable intelligence workflows.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="ingest-close-btn"
            onClick={onClose}
            disabled={isUploading}
            aria-label="Close ingest dialog"
          >
            ×
          </button>
        </div>

        {/* Modal Body */}
        {ingestedResult ? (
          /* SUCCESS VIEW */
          <div className="ingest-success-body">
            <div className="success-banner">
              <span className="success-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </span>
              <div className="success-meta">
                <span className="success-title">Contract Ingested & Indexed</span>
                <span className="success-desc">
                  Baseline version registered. Semantic embeddings generated and ready for audit and chat.
                </span>
              </div>
            </div>

            <div className="ingested-summary-card">
              <div className="summary-row">
                <span className="summary-label">Document Title</span>
                <span className="summary-value font-medium">{ingestedResult.title}</span>
              </div>
              <div className="summary-row">
                <span className="summary-label">Contract ID</span>
                <span className="summary-value summary-mono">{ingestedResult.contract_id}</span>
              </div>
              <div className="summary-row">
                <span className="summary-label">Counterparty</span>
                <span className="summary-value">{ingestedResult.counterparty || 'Pending Review'}</span>
              </div>
              <div className="summary-row">
                <span className="summary-label">Contract Type</span>
                <span className="summary-value">{ingestedResult.contract_type}</span>
              </div>
              <div className="summary-row">
                <span className="summary-label">Baseline Version</span>
                <span className="summary-value summary-tag">{ingestedResult.version || 'v1.0'}</span>
              </div>
              <div className="summary-row">
                <span className="summary-label">Vector Storage</span>
                <span className="summary-value summary-chunks">
                  {ingestedResult.chunks_indexed || 0} clauses indexed in ChromaDB
                </span>
              </div>
            </div>

            <div className="ingest-modal-actions">
              <button
                type="button"
                className="btn-modal-secondary"
                onClick={handleResetForAnother}
              >
                Ingest Another
              </button>
              <button
                type="button"
                className="btn-modal-primary"
                onClick={handleOpenContract}
              >
                Open in Contract Viewer
              </button>
            </div>
          </div>
        ) : (
          /* UPLOAD FORM VIEW */
          <form className="ingest-form" onSubmit={handleSubmit}>
            {error && (
              <div className="ingest-error-box" role="alert">
                <span className="error-icon" aria-hidden="true">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                </span>
                <span>{error}</span>
              </div>
            )}

            {/* Hidden native input */}
            <input
              type="file"
              ref={fileInputRef}
              accept=".docx,.pdf,.txt,.md"
              onChange={handleFileChange}
              style={{ display: 'none' }}
              disabled={isUploading}
            />

            {/* Drag & Drop Zone */}
            {!file ? (
              <div
                className={`dropzone ${dragActive ? 'drag-active' : ''}`}
                onDragEnter={handleDrag}
                onDragOver={handleDrag}
                onDragLeave={handleDrag}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current && fileInputRef.current.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    fileInputRef.current && fileInputRef.current.click()
                  }
                }}
              >
                <div className="dropzone-icon">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                </div>
                <div className="dropzone-text">
                  <span className="dropzone-prompt">
                    <strong>Click to upload</strong> or drag and drop
                  </span>
                  <span className="dropzone-sub">
                    DOCX, PDF, TXT, or MD (up to 30MB)
                  </span>
                </div>
                <div className="dropzone-chips">
                  <span className="format-chip">.docx</span>
                  <span className="format-chip">.pdf</span>
                  <span className="format-chip">.txt</span>
                  <span className="format-chip">.md</span>
                </div>
              </div>
            ) : (
              <div className="selected-file-card">
                <div className="selected-file-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                  </svg>
                </div>
                <div className="selected-file-meta">
                  <span className="selected-file-name" title={file.name}>
                    {file.name}
                  </span>
                  <span className="selected-file-size">
                    {formatFileSize(file.size)}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-remove-file"
                  onClick={handleRemoveFile}
                  disabled={isUploading}
                  title="Remove selected file"
                >
                  Change
                </button>
              </div>
            )}

            {/* Metadata Fields */}
            <div className="form-fields">
              <div className="form-group">
                <label htmlFor="ingest-title" className="form-label">
                  Document Title <span className="required-star">*</span>
                </label>
                <input
                  id="ingest-title"
                  type="text"
                  className="form-input"
                  placeholder="e.g. Master Services Agreement"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={isUploading}
                  required
                />
              </div>

              <div className="form-row-grid">
                <div className="form-group">
                  <label htmlFor="ingest-counterparty" className="form-label">
                    Counterparty
                  </label>
                  <input
                    id="ingest-counterparty"
                    type="text"
                    className="form-input"
                    placeholder="e.g. Acme Corp (optional)"
                    value={counterparty}
                    onChange={(e) => setCounterparty(e.target.value)}
                    disabled={isUploading}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="ingest-type" className="form-label">
                    Contract Type
                  </label>
                  <select
                    id="ingest-type"
                    className="form-select"
                    value={contractType}
                    onChange={(e) => setContractType(e.target.value)}
                    disabled={isUploading}
                  >
                    {CONTRACT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Upload progress state */}
            {isUploading && (
              <div className="upload-progress-box">
                <div className="spinner-sm" />
                <span className="upload-progress-text">{uploadStep}</span>
              </div>
            )}

            {/* Actions */}
            <div className="ingest-modal-actions">
              <button
                type="button"
                className="btn-modal-secondary"
                onClick={onClose}
                disabled={isUploading}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-modal-primary"
                disabled={!file || isUploading}
              >
                {isUploading ? 'Ingesting...' : 'Ingest Contract'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
