import React, { useState, useEffect, useCallback } from 'react'
import './HistoryView.css'

export default function HistoryView({ contract, onContractUpdate, onNavigateToTab }) {
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [actionNotice, setActionNotice] = useState(null)

  // Expandable diffs per commit: { [version_id]: boolean }
  const [expandedDiffs, setExpandedDiffs] = useState({})
  // Diff display mode per commit: { [version_id]: 'split' | 'inline' }
  const [diffModes, setDiffModes] = useState({})

  // Rollback Modal State
  const [rollbackTarget, setRollbackTarget] = useState(null)
  const [rollbackAuthor, setRollbackAuthor] = useState('Legal Counsel')
  const [rollbackReason, setRollbackReason] = useState('')
  const [rollingBack, setRollingBack] = useState(false)
  const [copiedSha, setCopiedSha] = useState(null)

  const fetchHistory = useCallback(async () => {
    if (!contract?.id) return
    try {
      setLoading(true)
      setError(null)
      const res = await fetch(`/api/contracts/${contract.id}/history`)
      if (!res.ok) {
        throw new Error(`Failed to load version history (HTTP ${res.status})`)
      }
      const data = await res.json()
      setHistory(data)

      // Auto-expand the most recent non-initial commit if diffs exist
      if (data.length > 0 && data[0].diffs && data[0].diffs.length > 0) {
        setExpandedDiffs((prev) => ({
          ...prev,
          [data[0].version_id]: true,
        }))
      }
    } catch (err) {
      console.error('[HistoryView] Fetch error:', err)
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [contract?.id])

  useEffect(() => {
    fetchHistory()
  }, [fetchHistory])

  const toggleDiffExpansion = (versionId) => {
    setExpandedDiffs((prev) => ({
      ...prev,
      [versionId]: !prev[versionId],
    }))
  }

  const setCommitDiffMode = (versionId, mode) => {
    setDiffModes((prev) => ({
      ...prev,
      [versionId]: mode,
    }))
  }

  const handleCopySha = (sha) => {
    navigator.clipboard?.writeText(sha)
    setCopiedSha(sha)
    setTimeout(() => setCopiedSha(null), 2000)
  }

  const openRollbackModal = (v) => {
    setRollbackTarget(v)
    setRollbackAuthor('Legal Counsel')
    setRollbackReason(`Rollback to previous approved state of version ${v.version_tag}`)
  }

  const closeRollbackModal = () => {
    if (rollingBack) return
    setRollbackTarget(null)
    setRollbackReason('')
  }

  const handleExecuteRollback = async () => {
    if (!rollbackTarget || !contract?.id || rollingBack) return

    try {
      setRollingBack(true)
      setError(null)

      const payload = {
        target_version_id: rollbackTarget.version_id,
        author_name: rollbackAuthor.trim() || 'Legal Counsel',
        reason: rollbackReason.trim() || `Reverted contract text to ${rollbackTarget.version_tag}`,
      }

      const res = await fetch(`/api/contracts/${contract.id}/rollback/${rollbackTarget.version_id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.detail || `Rollback failed: HTTP ${res.status}`)
      }

      const commitRes = await res.json()
      setActionNotice(`Successfully rolled back to snapshot ${rollbackTarget.version_tag}! Created new auditable commit ${commitRes.version_tag}.`)
      closeRollbackModal()

      // Fetch fresh contract state so parent tabs and header update immediately
      try {
        const refreshRes = await fetch(`/api/contracts/${contract.id}`)
        if (refreshRes.ok) {
          const fresh = await refreshRes.json()
          if (onContractUpdate) onContractUpdate(fresh)
        }
      } catch (err) {
        console.warn('[HistoryView] Refresh parent contract failed:', err)
      }

      // Re-fetch history tree
      await fetchHistory()
    } catch (err) {
      console.error('[HistoryView] Rollback execution failed:', err)
      setError(err.message)
    } finally {
      setRollingBack(false)
    }
  }

  const formatDate = (isoString) => {
    if (!isoString) return ''
    try {
      const d = new Date(isoString)
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    } catch {
      return isoString
    }
  }

  return (
    <div className="history-view">
      {/* Header Summary Card */}
      <div className="history-header-card">
        <div className="history-header-left">
          <div className="history-header-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
          </div>
          <div className="history-header-text">
            <h2>Version Audit Trail & Commit History</h2>
            <p>Immutable chronological ledger of all authorized redlines, counsel approvals, and clause diffs.</p>
          </div>
        </div>
        <div className="history-header-actions">
          <span className="history-stats-badge">
            {history.length} {history.length === 1 ? 'commit' : 'commits'}
          </span>
          <button
            type="button"
            className="btn-refresh-history"
            onClick={fetchHistory}
            disabled={loading}
            title="Refresh commit history"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
            </svg>
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Action Notice Toast */}
      {actionNotice && (
        <div className="history-alert-banner success">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          <span>{actionNotice}</span>
          <button
            type="button"
            style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: '#065f46' }}
            onClick={() => setActionNotice(null)}
          >
            ✕
          </button>
        </div>
      )}

      {/* Global Error Notice */}
      {error && (
        <div className="history-alert-banner error">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>{error}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && history.length === 0 && (
        <div className="history-loading-card">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ animation: 'spin 1s linear infinite' }}>
            <line x1="12" y1="2" x2="12" y2="6" />
            <line x1="12" y1="18" x2="12" y2="22" />
            <line x1="4.93" y1="4.93" x2="7.76" y2="7.76" />
            <line x1="16.24" y1="16.24" x2="19.07" y2="19.07" />
            <line x1="2" y1="12" x2="6" y2="12" />
            <line x1="18" y1="12" x2="22" y2="12" />
            <line x1="4.93" y1="19.07" x2="7.76" y2="16.24" />
            <line x1="16.24" y1="7.76" x2="19.07" y2="4.93" />
          </svg>
          <span>Loading immutable version tree...</span>
        </div>
      )}

      {/* Empty State */}
      {!loading && history.length === 0 && (
        <div className="history-empty-card">
          <h3>No Version History Found</h3>
          <p>No historical commits have been recorded for this contract yet.</p>
        </div>
      )}

      {/* Chronological Commit Timeline */}
      {history.length > 0 && (
        <div className="timeline-container">
          {history.map((v) => {
            const isCurrent = v.is_current
            const isExpanded = Boolean(expandedDiffs[v.version_id])
            const currentDiffMode = diffModes[v.version_id] || 'split'
            const hasDiffs = v.diffs && v.diffs.length > 0

            return (
              <div key={v.version_id} className={`timeline-entry ${isCurrent ? 'is-current' : ''}`}>
                {/* Node on vertical timeline track */}
                <div className="timeline-node" title={isCurrent ? 'Current Active Version' : 'Historical Snapshot'}>
                  <div className="timeline-node-inner" />
                </div>

                {/* Commit Card */}
                <div className="commit-card">
                  {/* Card Header Row */}
                  <div className="commit-card-header">
                    <div className="commit-header-left">
                      <span className="commit-version-badge">
                        {v.version_tag}
                      </span>
                      {isCurrent && (
                        <span className="commit-active-badge">
                          <span className="commit-active-dot" />
                          ACTIVE VERSION
                        </span>
                      )}
                      <button
                        type="button"
                        className="commit-sha-badge"
                        onClick={() => handleCopySha(v.version_id)}
                        title="Click to copy commit ID"
                      >
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </svg>
                        <span>{v.version_id.slice(0, 16)}</span>
                        {copiedSha === v.version_id && <span style={{ color: '#059669', fontSize: '0.7rem' }}>Copied!</span>}
                      </button>
                    </div>

                    <div className="commit-header-right">
                      <span className="commit-author">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                          <circle cx="12" cy="7" r="4" />
                        </svg>
                        {v.author_name}
                      </span>
                      <span className="commit-time">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="12 6 12 12 16 14" />
                        </svg>
                        {formatDate(v.created_at)}
                      </span>
                    </div>
                  </div>

                  {/* Card Body */}
                  <div className="commit-card-body">
                    <h3 className="commit-message-title">{v.commit_message}</h3>
                    {v.changelog_summary && (
                      <div className="commit-changelog-summary">
                        <p>{v.changelog_summary}</p>
                      </div>
                    )}
                  </div>

                  {/* Card Footer Toolbar */}
                  <div className="commit-card-footer">
                    <div className="commit-footer-left">
                      {hasDiffs ? (
                        <button
                          type="button"
                          className="btn-toggle-diffs"
                          onClick={() => toggleDiffExpansion(v.version_id)}
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            style={{
                              transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                              transition: 'transform 0.15s ease',
                            }}
                          >
                            <polyline points="9 18 15 12 9 6" />
                          </svg>
                          <span>{isExpanded ? 'Hide Redline Diffs' : 'View Redline Diffs'}</span>
                          <span className="diff-count-pill">{v.diffs.length}</span>
                        </button>
                      ) : (
                        <span style={{ fontSize: '0.8125rem', color: '#94a3b8', fontStyle: 'italic' }}>
                          Baseline inception version (no parent diffs)
                        </span>
                      )}
                    </div>

                    <div className="commit-footer-right">
                      {/* Download .docx snapshot */}
                      <a
                        href={`/api/contracts/${contract.id}/export?version_tag=${encodeURIComponent(v.version_tag)}`}
                        className="btn-download-docx"
                        download
                        title={`Download Word (.docx) snapshot of ${v.version_tag}`}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="7 10 12 15 17 10" />
                          <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                        <span>Download .docx</span>
                      </a>

                      {/* 1-Click Rollback (disabled on active version) */}
                      {!isCurrent && (
                        <button
                          type="button"
                          className="btn-rollback-trigger"
                          onClick={() => openRollbackModal(v)}
                          title={`Rollback contract text to state of ${v.version_tag}`}
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="1 4 1 10 7 10" />
                            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                          </svg>
                          <span>Rollback to {v.version_tag}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expandable Clause Diffs Panel */}
                  {hasDiffs && isExpanded && (
                    <div className="commit-diffs-panel">
                      <div className="diffs-panel-header">
                        <span className="diffs-panel-title">
                          Audit Diffs ({v.diffs.length} {v.diffs.length === 1 ? 'clause' : 'clauses'} modified)
                        </span>
                        <div className="diff-mode-switcher">
                          <button
                            type="button"
                            className={`diff-mode-btn ${currentDiffMode === 'split' ? 'active' : ''}`}
                            onClick={() => setCommitDiffMode(v.version_id, 'split')}
                          >
                            Side-by-Side Split
                          </button>
                          <button
                            type="button"
                            className={`diff-mode-btn ${currentDiffMode === 'inline' ? 'active' : ''}`}
                            onClick={() => setCommitDiffMode(v.version_id, 'inline')}
                          >
                            Inline Redline
                          </button>
                        </div>
                      </div>

                      {v.diffs.map((diff, dIdx) => (
                        <div key={dIdx} className="clause-diff-card">
                          <div className="clause-diff-header">
                            <div className="clause-diff-meta">
                              <span className="clause-sec-pill">{diff.section_number}</span>
                              <span className="clause-sec-title">{diff.section_title}</span>
                            </div>
                            {diff.rationale && (
                              <span className="clause-rationale-tag">
                                Rationale: {diff.rationale}
                              </span>
                            )}
                          </div>

                          {currentDiffMode === 'split' ? (
                            <div className="split-diff-grid">
                              <div className="split-diff-col before-col">
                                <div className="split-col-header">Prior State</div>
                                <div
                                  className="split-pane-content"
                                  dangerouslySetInnerHTML={{
                                    __html: diff.before_html || `<del>${diff.before_text}</del>`,
                                  }}
                                />
                              </div>
                              <div className="split-diff-col after-col">
                                <div className="split-col-header">Committed State</div>
                                <div
                                  className="split-pane-content"
                                  dangerouslySetInnerHTML={{
                                    __html: diff.after_html || `<ins>${diff.after_text}</ins>`,
                                  }}
                                />
                              </div>
                            </div>
                          ) : (
                            <div
                              className="inline-diff-content"
                              dangerouslySetInnerHTML={{
                                __html: diff.diff_html || diff.after_text,
                              }}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Rollback Authorization Modal */}
      {rollbackTarget && (
        <div className="rollback-modal-overlay" onClick={closeRollbackModal}>
          <div className="rollback-modal" onClick={(e) => e.stopPropagation()}>
            <div className="rollback-modal-header">
              <div className="modal-header-left">
                <div className="modal-header-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="1 4 1 10 7 10" />
                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                  </svg>
                </div>
                <h3 className="rollback-modal-title">
                  Authorize Rollback to {rollbackTarget.version_tag}
                </h3>
              </div>
              <button
                type="button"
                className="btn-modal-close"
                onClick={closeRollbackModal}
                disabled={rollingBack}
              >
                ✕
              </button>
            </div>

            <div className="rollback-modal-body">
              <div className="rollback-warning-notice">
                <strong>Git-Style Immutable Audit Guarantee:</strong> Rolling back will not delete or mutate any existing version history. It will create a brand new commit restoring the exact text of <strong>{rollbackTarget.version_tag}</strong>, re-index vector search, and run an intake compliance audit.
              </div>

              <div className="rollback-form-field">
                <label className="rollback-form-label">Authorizing Counsel Name</label>
                <input
                  type="text"
                  className="rollback-form-input"
                  value={rollbackAuthor}
                  onChange={(e) => setRollbackAuthor(e.target.value)}
                  placeholder="Legal Counsel"
                  disabled={rollingBack}
                />
              </div>

              <div className="rollback-form-field">
                <label className="rollback-form-label">Audit Reason / Justification</label>
                <input
                  type="text"
                  className="rollback-form-input"
                  value={rollbackReason}
                  onChange={(e) => setRollbackReason(e.target.value)}
                  placeholder={`Rollback to ${rollbackTarget.version_tag} state`}
                  disabled={rollingBack}
                />
              </div>
            </div>

            <div className="rollback-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={closeRollbackModal}
                disabled={rollingBack}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-modal-confirm-rollback"
                onClick={handleExecuteRollback}
                disabled={rollingBack}
              >
                {rollingBack ? (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ animation: 'spin 1s linear infinite' }}>
                      <line x1="12" y1="2" x2="12" y2="6" />
                      <line x1="12" y1="18" x2="12" y2="22" />
                      <line x1="4.93" y1="4.93" x2="7.76" y2="7.76" />
                      <line x1="16.24" y1="16.24" x2="19.07" y2="19.07" />
                    </svg>
                    <span>Committing Rollback...</span>
                  </>
                ) : (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="1 4 1 10 7 10" />
                      <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                    </svg>
                    <span>Confirm Rollback to {rollbackTarget.version_tag}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
