import { useEffect, useRef, useState } from 'react'
import { Flag, Heart, Lock, MessageCircle, Trash2, Unlock, X } from 'lucide-react'
import { formatInstagramShortTime, type FeedComment } from '../lib/createStore'

const QUICK_EMOJIS = ['❤️', '🙌', '🔥', '👏', '😢', '😍', '😮', '😂']

export interface CommentCardsPanelProps {
  postAuthorHandle: string
  postAuthorUid?: string
  postAuthorAvatar?: string
  postCaption?: string
  postCreatedAt?: string
  comments: FeedComment[]
  allowComments: boolean
  isPostOwner?: boolean
  viewerUid?: string
  viewerName: string
  viewerHandle: string
  viewerAvatar?: string
  loading?: boolean
  onAddComment: (text: string, replyToHandle?: string) => void
  onLikeComment: (commentId: string, currentLikes: number) => void
  onDeleteComment?: (commentId: string) => void
  onReportComment?: (comment: FeedComment) => void
  onToggleAllowComments?: () => void
  compact?: boolean
}

function normalizeHandle(raw: string): string {
  return raw.replace(/^@/, '').trim().toLowerCase()
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'TM'
  return parts
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

export function CommentCardsPanel({
  postAuthorHandle,
  postAuthorUid,
  postAuthorAvatar,
  postCaption,
  postCreatedAt,
  comments,
  allowComments,
  isPostOwner = false,
  viewerUid,
  viewerName,
  viewerHandle,
  viewerAvatar,
  loading = false,
  onAddComment,
  onLikeComment,
  onDeleteComment,
  onReportComment,
  onToggleAllowComments,
  compact = false,
}: CommentCardsPanelProps) {
  const [draft, setDraft] = useState('')
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listEndRef = useRef<HTMLDivElement | null>(null)
  const prevCountRef = useRef(comments.length)

  useEffect(() => {
    if (comments.length > prevCountRef.current) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
    prevCountRef.current = comments.length
  }, [comments.length])

  const cleanPostAuthorHandle = normalizeHandle(postAuthorHandle)
  const cleanViewerHandle = normalizeHandle(viewerHandle)

  const handleSubmit = () => {
    const trimmed = draft.trim()
    if (!trimmed || !allowComments) return
    onAddComment(trimmed, replyTo || undefined)
    setDraft('')
    setReplyTo(null)
  }

  const handleReplyClick = (targetHandle: string) => {
    const formatted = targetHandle.startsWith('@') ? targetHandle : `@${targetHandle}`
    setReplyTo(formatted)
    if (!draft.toLowerCase().includes(formatted.toLowerCase())) {
      setDraft((curr) => (curr.trim() ? `${formatted} ${curr}` : `${formatted} `))
    }
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }

  const handleEmojiPick = (emoji: string) => {
    if (!allowComments) return
    setDraft((curr) => `${curr}${curr && !curr.endsWith(' ') ? ' ' : ''}${emoji} `)
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }

  return (
    <div className="flex flex-col min-h-0 flex-1">
      {/* Optional Post Caption Context */}
      {postCaption && !compact && (
        <div className="px-4 py-3 border-b border-[#E6EAF2] dark:border-slate-800 flex items-start gap-3 bg-[#F8FAFF]/60 dark:bg-slate-900/60">
          {postAuthorAvatar ? (
            <img
              src={postAuthorAvatar}
              alt={postAuthorHandle}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover shrink-0 border border-black/10 dark:border-white/10"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] flex items-center justify-center text-white text-[10px] font-bold shrink-0">
              {getInitials(cleanPostAuthorHandle || 'TM')}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <div className="text-xs leading-relaxed text-slate-800 dark:text-slate-200">
              <span className="font-bold mr-1.5">{cleanPostAuthorHandle}</span>
              <span>{postCaption}</span>
            </div>
            {postCreatedAt && (
              <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                {formatInstagramShortTime(postCreatedAt)}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Comment Cards List */}
      <div
        className={`flex-1 overflow-y-auto px-4 ${
          compact ? 'py-3 space-y-2.5 max-h-72' : 'py-3.5 space-y-3'
        }`}
      >
        {loading && comments.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            Loading comments...
          </div>
        ) : comments.length === 0 ? (
          <div className="py-8 text-center space-y-1.5">
            <div className="w-11 h-11 rounded-full bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 mx-auto flex items-center justify-center text-slate-400">
              <MessageCircle className="w-5 h-5" />
            </div>
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
              No comments yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {allowComments
                ? 'Start the conversation below.'
                : 'Comments are currently turned off.'}
            </p>
          </div>
        ) : (
          comments.map((c) => {
            const cCleanHandle = normalizeHandle(c.authorHandle || c.authorName)
            const isCommentPostAuthor =
              (postAuthorUid && c.authorUid && c.authorUid === postAuthorUid) ||
              (cleanPostAuthorHandle && cCleanHandle === cleanPostAuthorHandle)
            const isCommentOwner = Boolean(
              (viewerUid && c.authorUid && c.authorUid === viewerUid) ||
                (cleanViewerHandle && cCleanHandle === cleanViewerHandle)
            )
            const canDelete = Boolean(onDeleteComment && (isPostOwner || isCommentOwner))
            const canReport = Boolean(onReportComment && !isCommentOwner && c.authorUid)
            const likesCount = Math.max(0, c.likesCount || 0)

            return (
              <div
                key={c.id}
                className="group rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/55 border border-[#E6EAF2] dark:border-slate-800 px-3 py-2.5 flex items-start gap-2.5 transition-colors hover:border-[#0072FF]/35"
              >
                {c.authorAvatar ? (
                  <img
                    src={c.authorAvatar}
                    alt={c.authorName}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover shrink-0 border border-black/10 dark:border-white/10 mt-0.5"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] flex items-center justify-center text-white text-[10px] font-bold shrink-0 mt-0.5">
                    {getInitials(c.authorName)}
                  </div>
                )}

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {cCleanHandle || c.authorName}
                    </span>
                    {isCommentPostAuthor && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#0072FF]/12 text-[#0072FF] dark:text-sky-400">
                        Author
                      </span>
                    )}
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {formatInstagramShortTime(c.createdAt)}
                    </span>
                  </div>

                  {c.replyToHandle && (
                    <div className="text-[11px] text-[#0072FF] dark:text-sky-400 font-medium mt-0.5">
                      Replying to @{normalizeHandle(c.replyToHandle)}
                    </div>
                  )}

                  <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed mt-0.5 break-words whitespace-pre-line">
                    {c.text}
                  </p>

                  <div className="flex items-center gap-3.5 mt-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {likesCount > 0 && (
                      <span className="tabular-nums">
                        {likesCount} {likesCount === 1 ? 'like' : 'likes'}
                      </span>
                    )}
                    {allowComments && (
                      <button
                        type="button"
                        onClick={() => handleReplyClick(c.authorHandle || c.authorName)}
                        className="hover:text-[#0072FF] cursor-pointer py-0.5"
                      >
                        Reply
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => onDeleteComment?.(c.id)}
                        aria-label={`Delete comment by ${c.authorName}`}
                        className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-500 cursor-pointer py-0.5"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </button>
                    )}
                    {canReport && (
                      <button
                        type="button"
                        onClick={() => onReportComment?.(c)}
                        aria-label={`Report comment by ${c.authorName}`}
                        className="inline-flex items-center gap-1 text-slate-400 hover:text-[#0072FF] cursor-pointer py-0.5"
                      >
                        <Flag className="w-3 h-3" />
                        <span>Report</span>
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onLikeComment(c.id, likesCount)}
                  aria-label={c.likedByMe ? 'Unlike comment' : 'Like comment'}
                  className={`min-w-[36px] min-h-[36px] flex flex-col items-center justify-center rounded-xl transition-transform active:scale-125 cursor-pointer shrink-0 ${
                    c.likedByMe
                      ? 'text-rose-500'
                      : 'text-slate-400 hover:text-rose-500'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${c.likedByMe ? 'fill-rose-500' : ''}`} />
                </button>
              </div>
            )
          })
        )}
        <div ref={listEndRef} />
      </div>

      {/* Composer OR Comments Turned Off State */}
      {!allowComments ? (
        <div className="px-4 py-3.5 border-t border-[#E6EAF2] dark:border-slate-800 bg-[#F8FAFF] dark:bg-slate-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="w-4 h-4 shrink-0" />
            <span>Comments are turned off for this post.</span>
          </div>
          {isPostOwner && onToggleAllowComments && (
            <button
              type="button"
              onClick={onToggleAllowComments}
              className="min-h-[36px] px-3 rounded-xl bg-[#0072FF] text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Turn on
            </button>
          )}
        </div>
      ) : (
        <div className="border-t border-[#E6EAF2] dark:border-slate-800 bg-white dark:bg-slate-900">
          {/* Quick Emoji Reaction Strip */}
          <div className="px-3 pt-2 pb-1 flex items-center justify-between gap-1 overflow-x-auto no-scrollbar">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleEmojiPick(emoji)}
                aria-label={`Insert ${emoji}`}
                className="min-w-[36px] h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-lg flex items-center justify-center transition-transform active:scale-125 cursor-pointer shrink-0"
              >
                {emoji}
              </button>
            ))}
          </div>

          {/* Reply Context Banner */}
          {replyTo && (
            <div className="px-4 py-1.5 bg-[#F8FAFF] dark:bg-slate-800/80 border-y border-[#E6EAF2] dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-600 dark:text-slate-300">
                Replying to <strong className="text-[#0072FF]">{replyTo}</strong>
              </span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                aria-label="Cancel reply"
                className="w-6 h-6 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Comment Input Row */}
          <div className="px-3.5 py-2.5 flex items-center gap-2.5">
            {viewerAvatar ? (
              <img
                src={viewerAvatar}
                alt={viewerName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover shrink-0 border border-black/10 dark:border-white/10"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] flex items-center justify-center text-white text-[10px] font-bold shrink-0">
                {getInitials(viewerName)}
              </div>
            )}
            <input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleSubmit()
                }
              }}
              placeholder={
                replyTo
                  ? `Reply to ${replyTo}...`
                  : `Add a comment as ${cleanViewerHandle || viewerName}...`
              }
              maxLength={500}
              className="flex-1 min-h-[40px] px-3.5 rounded-full bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs sm:text-sm outline-none focus:border-[#0072FF]"
            />
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!draft.trim()}
              className="min-h-[40px] px-4 rounded-full bg-[#0072FF] disabled:bg-slate-200 dark:disabled:bg-slate-800 text-white disabled:text-slate-400 text-xs font-bold cursor-pointer disabled:cursor-not-allowed transition-colors shrink-0"
            >
              Post
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export interface PostCommentsSheetProps extends CommentCardsPanelProps {
  open: boolean
  onClose: () => void
  postLocation?: string
}

export function PostCommentsSheet({
  open,
  onClose,
  postLocation,
  comments,
  allowComments,
  isPostOwner = false,
  onToggleAllowComments,
  ...panelProps
}: PostCommentsSheetProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[1065] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Comments"
        className="w-full sm:max-w-lg h-[78vh] sm:h-[640px] max-h-[88vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-[#E6EAF2] dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Drag Handle (mobile) + Sheet Header */}
        <div className="pt-2 sm:pt-0 border-b border-[#E6EAF2] dark:border-slate-800">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-1 sm:hidden" />
          <div className="px-4 py-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Comments{' '}
                <span className="text-slate-400 font-semibold tabular-nums">
                  ({comments.length})
                </span>
              </h2>
              {postLocation && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {postLocation}
                </p>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {isPostOwner && onToggleAllowComments && (
                <button
                  type="button"
                  onClick={onToggleAllowComments}
                  className="min-h-[36px] px-2.5 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer hover:border-[#0072FF]"
                >
                  {allowComments ? (
                    <>
                      <Lock className="w-3.5 h-3.5 text-slate-500" />
                      <span>Turn off</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3.5 h-3.5 text-[#0072FF]" />
                      <span>Turn on</span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close comments"
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <CommentCardsPanel
          comments={comments}
          allowComments={allowComments}
          isPostOwner={isPostOwner}
          onToggleAllowComments={onToggleAllowComments}
          {...panelProps}
        />
      </div>
    </div>
  )
}

export default PostCommentsSheet
