import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../api/axios'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import Spinner from '../components/Spinner'
import Avatar from '../components/Avatar'
import {
  IconUsers,
  IconSwaps,
  IconShield,
  IconCheckCircle,
  IconRepeat,
  IconClock,
  IconArrowRight,
  IconTrendingUp,
  IconCheck,
  IconX
} from '../components/Icons'

export default function AdminDashboard() {
  const { user } = useAuth()
  const { addToast } = useToast()

  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(null)

  async function loadOverview() {
    try {
      const { data: res } = await api.get('/admin/overview')
      setData(res)
    } catch (err) {
      addToast('Failed to load admin overview', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadOverview()
    const interval = setInterval(loadOverview, 30000)
    return () => clearInterval(interval)
  }, [])

  async function handleQuickApprove(item) {
    if (!window.confirm(`Approve "${item.skillName}" for ${item.user?.name}?`)) return
    setActionLoading(item._id + 'approve')
    try {
      await api.put(`/admin/verifications/${item._id}/approve`)
      addToast(`Approved "${item.skillName}" for ${item.user?.name} 🎓`, 'success')
      loadOverview()
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to approve', 'error')
    } finally {
      setActionLoading(null)
    }
  }

  if (loading) {
    return <Spinner message="Loading platform command center…" />
  }

  if (!data) {
    return <div className="page"><p>Unable to load admin overview.</p></div>
  }

  const { metrics, recentVerifications, recentSwaps, recentUsers, system } = data

  // Compute swap success rate
  const totalDone = (metrics.swaps.completed || 0) + (metrics.swaps.cancelled || 0) + (metrics.swaps.rejected || 0)
  const successRate = totalDone > 0 ? Math.round((metrics.swaps.completed / totalDone) * 100) : 0

  return (
    <div className="page dashboard-page">
      {/* ─── 1. Admin Hero Banner ─────────────────────────────────── */}
      <div className="dash-hero-banner">
        <div className="dash-hero-info">
          <Avatar name={user?.name || 'Admin'} size={54} />
          <div className="dash-hero-titles">
            <div className="dash-tag-row">
              <span className="dash-pill-badge" style={{ color: '#f59e0b', borderColor: '#f59e0b' }}>
                ⚡ Platform Command Center
              </span>
              <span className="dash-pill-badge" style={{
                background: system?.status === 'healthy' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                color: system?.status === 'healthy' ? '#10b981' : '#ef4444',
                borderColor: system?.status === 'healthy' ? '#10b981' : '#ef4444'
              }}>
                <span style={{
                  display: 'inline-block', width: 7, height: 7, borderRadius: '50%',
                  background: system?.status === 'healthy' ? '#10b981' : '#ef4444',
                  marginRight: 5
                }} />
                {system?.status === 'healthy' ? 'System Healthy' : 'System Issue'}
              </span>
            </div>
            <h1 className="dash-main-title">
              Welcome back, {user?.name || 'Administrator'}
            </h1>
            <p className="dash-sub-text">
              Platform Administrator &amp; Skill Verification Officer. Server uptime: {Math.floor((system?.uptime || 0) / 60)} min.
            </p>
          </div>
        </div>

        <div className="dash-hero-meta">
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <Link to="/admin" className="btn btn-primary btn-sm shadow-glow">
              <IconShield size={14} /> Verification Queue <IconArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>

      {/* ─── 2. Platform KPI Metrics Grid ─────────────────────────── */}
      <div className="dash-metrics-grid">
        {/* Users */}
        <div className="dash-metric-card">
          <div className="metric-header">
            <span className="metric-label">REGISTERED USERS</span>
            <span className="metric-icon" style={{ color: '#6366f1' }}><IconUsers size={18} /></span>
          </div>
          <div className="metric-value">{metrics.users.total}</div>
          <div className="metric-footer">
            <span className="metric-sub-stat">{metrics.users.students} students</span>
            <span className="metric-badge badge-info">{metrics.users.admins} admin{metrics.users.admins !== 1 ? 's' : ''}</span>
          </div>
        </div>

        {/* Total Exchanges */}
        <div className="dash-metric-card">
          <div className="metric-header">
            <span className="metric-label">TOTAL EXCHANGES</span>
            <span className="metric-icon" style={{ color: '#8b5cf6' }}><IconSwaps size={18} /></span>
          </div>
          <div className="metric-value">{metrics.swaps.total}</div>
          <div className="metric-footer">
            <span className="metric-sub-stat">{metrics.swaps.active} active</span>
            <span className="metric-badge badge-success">{metrics.swaps.completed} completed</span>
          </div>
        </div>

        {/* Pending Proposals */}
        <div className="dash-metric-card">
          <div className="metric-header">
            <span className="metric-label">PENDING PROPOSALS</span>
            <span className="metric-icon" style={{ color: '#f59e0b' }}><IconClock size={18} /></span>
          </div>
          <div className="metric-value">{metrics.swaps.pending}</div>
          <div className="metric-footer">
            <span className="metric-sub-stat">{metrics.swaps.cancelled} cancelled</span>
            <span className="metric-badge badge-muted">{metrics.swaps.rejected} rejected</span>
          </div>
        </div>

        {/* Skill Verifications */}
        <div className="dash-metric-card">
          <div className="metric-header">
            <span className="metric-label">SKILL VERIFICATIONS</span>
            <span className="metric-icon" style={{ color: '#10b981' }}><IconShield size={18} /></span>
          </div>
          <div className="metric-value">{metrics.verifications.total}</div>
          <div className="metric-footer">
            <span className="metric-sub-stat" style={{ color: '#f59e0b' }}>
              {metrics.verifications.pending} pending
            </span>
            <span className="metric-badge badge-success">{metrics.verifications.verified} approved</span>
          </div>
        </div>

        {/* Circular Exchanges */}
        <div className="dash-metric-card">
          <div className="metric-header">
            <span className="metric-label">CIRCULAR EXCHANGES</span>
            <span className="metric-icon" style={{ color: '#ec4899' }}><IconRepeat size={18} /></span>
          </div>
          <div className="metric-value">{metrics.circular.total}</div>
          <div className="metric-footer">
            <span className="metric-sub-stat">{metrics.circular.active} active</span>
            <span className="metric-badge badge-success">{metrics.circular.completed} completed</span>
          </div>
        </div>

        {/* Success Rate */}
        <div className="dash-metric-card">
          <div className="metric-header">
            <span className="metric-label">EXCHANGE SUCCESS RATE</span>
            <span className="metric-icon" style={{ color: '#06b6d4' }}><IconTrendingUp size={18} /></span>
          </div>
          <div className="metric-value">{totalDone > 0 ? `${successRate}%` : '—'}</div>
          <div className="metric-footer">
            <span className="metric-sub-stat">{metrics.users.verified} verified users</span>
            <span className="metric-badge badge-info">{totalDone > 0 ? 'Live' : 'No data yet'}</span>
          </div>
        </div>
      </div>

      {/* ─── 3. Pending Verification Queue (Quick Actions) ────────── */}
      <div className="dash-section">
        <div className="dash-section-header">
          <h2 className="dash-section-title">
            <IconShield size={18} /> Pending Verification Queue
            {metrics.verifications.pending > 0 && (
              <span className="badge-count" style={{
                background: '#f59e0b', color: '#fff', borderRadius: '9999px',
                padding: '2px 8px', fontSize: '0.75rem', marginLeft: 8, fontWeight: 700
              }}>
                {metrics.verifications.pending}
              </span>
            )}
          </h2>
          <Link to="/admin" className="dash-link-action">
            Full Queue <IconArrowRight size={14} />
          </Link>
        </div>

        {recentVerifications.length === 0 ? (
          <div className="admin-empty-state">
            <IconCheckCircle size={32} />
            <p>All skill verifications are reviewed. No pending submissions.</p>
          </div>
        ) : (
          <div className="admin-verification-queue">
            {recentVerifications.map(item => (
              <div key={item._id} className="admin-queue-card">
                <div className="admin-queue-info">
                  <Avatar name={item.user?.name || 'User'} size={36} />
                  <div>
                    <div className="admin-queue-name">{item.user?.name}</div>
                    <div className="admin-queue-detail">
                      <strong>{item.skillName}</strong> · {item.evidenceType} · {item.category}
                    </div>
                    <div className="admin-queue-time">
                      Submitted {new Date(item.createdAt).toLocaleDateString([], { dateStyle: 'medium' })}
                    </div>
                  </div>
                </div>
                <div className="admin-queue-actions">
                  <button
                    className="btn btn-success btn-sm"
                    disabled={actionLoading === item._id + 'approve'}
                    onClick={() => handleQuickApprove(item)}
                  >
                    <IconCheck size={14} /> Approve
                  </button>
                  <Link to="/admin" className="btn btn-secondary btn-sm">
                    Review
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ─── 4. Recent Exchanges ──────────────────────────────────── */}
      <div className="dash-section">
        <div className="dash-section-header">
          <h2 className="dash-section-title">
            <IconSwaps size={18} /> Recent Exchanges
          </h2>
        </div>

        {recentSwaps.length === 0 ? (
          <div className="admin-empty-state">
            <IconSwaps size={32} />
            <p>No exchange activity recorded on the platform yet.</p>
          </div>
        ) : (
          <div className="admin-recent-list">
            {recentSwaps.map(swap => {
              const statusColors = {
                pending: '#f59e0b', accepted: '#3b82f6', completed: '#10b981',
                cancelled: '#6b7280', rejected: '#ef4444'
              }
              return (
                <div key={swap._id} className="admin-recent-card">
                  <div className="admin-recent-info">
                    <div className="admin-recent-users">
                      <Avatar name={swap.fromUser?.name || '?'} size={28} />
                      <span className="admin-arrow">→</span>
                      <Avatar name={swap.toUser?.name || '?'} size={28} />
                    </div>
                    <div>
                      <div className="admin-recent-skills">
                        {swap.offeredSkill} ⇄ {swap.wantedSkill}
                      </div>
                      <div className="admin-recent-names">
                        {swap.fromUser?.name} → {swap.toUser?.name}
                      </div>
                    </div>
                  </div>
                  <span className="admin-status-pill" style={{
                    background: `${statusColors[swap.status] || '#6b7280'}18`,
                    color: statusColors[swap.status] || '#6b7280',
                    borderColor: `${statusColors[swap.status] || '#6b7280'}40`
                  }}>
                    {swap.status}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* ─── 5. Recently Registered Users ─────────────────────────── */}
      <div className="dash-section">
        <div className="dash-section-header">
          <h2 className="dash-section-title">
            <IconUsers size={18} /> Recently Registered Users
          </h2>
        </div>

        {recentUsers.length === 0 ? (
          <div className="admin-empty-state">
            <IconUsers size={32} />
            <p>No recent user registrations.</p>
          </div>
        ) : (
          <div className="admin-users-grid">
            {recentUsers.map(u => (
              <Link key={u._id} to={`/profile/${u._id}`} className="admin-user-card">
                <Avatar name={u.name} size={40} />
                <div className="admin-user-info">
                  <div className="admin-user-name">{u.name}</div>
                  <div className="admin-user-email">{u.email}</div>
                  <div className="admin-user-skills">
                    {(u.skillsOffered || []).slice(0, 3).map((s, i) => (
                      <span key={i} className="admin-skill-chip">{s.skill}</span>
                    ))}
                    {(u.skillsOffered || []).length > 3 && (
                      <span className="admin-skill-chip">+{u.skillsOffered.length - 3}</span>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
