import React, { useEffect, useState } from 'react';
import {
  collection,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Headphones,
  Image as ImageIcon,
  Loader2,
  Plus,
  Send,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { compressImageToJpegBase64, formatRelativeTime, toMillis } from '../lib/utils';
import { createSupportTicket, replySupportTicket } from '../lib/zynkoApi';
import { SupportMessageDoc, SupportTicketDoc } from '../types/zynko';
import { MediaRenderer } from './MediaRenderer';

interface CustomerServiceModalProps {
  uid?: string;
  userEmail?: string;
  userName?: string;
  onClose: () => void;
  onImageClick?: (src: string) => void;
}

const GUEST_TICKETS_KEY = 'zynko_guest_ticket_ids';

export const CustomerServiceModal: React.FC<CustomerServiceModalProps> = ({
  uid,
  userEmail,
  userName,
  onClose,
  onImageClick,
}) => {
  const [tickets, setTickets] = useState<SupportTicketDoc[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessageDoc[]>([]);
  const [creating, setCreating] = useState(false);

  // New ticket form
  const [name, setName] = useState(userName || '');
  const [email, setEmail] = useState(userEmail || '');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Reply form
  const [replyText, setReplyText] = useState('');
  const [replyPhotos, setReplyPhotos] = useState<string[]>([]);
  const [sendingReply, setSendingReply] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (uid) {
      const q = query(
        collection(db, 'support_tickets'),
        where('userId', '==', uid)
      );
      const unsub = onSnapshot(
        q,
        (snap) => {
          const list: SupportTicketDoc[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SupportTicketDoc, 'id'>),
          }));
          list.sort((a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt));
          setTickets(list);
          if (list.length === 0) setCreating(true);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'support_tickets', true)
      );
      return () => unsub();
    } else {
      // Pre-login: load guest ticket IDs from localStorage or email
      let storedIds: string[] = [];
      try {
        storedIds = JSON.parse(localStorage.getItem(GUEST_TICKETS_KEY) || '[]');
      } catch {
        storedIds = [];
      }
      if (storedIds.length === 0) {
        setCreating(true);
        return;
      }
      const unsub = onSnapshot(
        query(collection(db, 'support_tickets')),
        (snap) => {
          const list: SupportTicketDoc[] = snap.docs
            .filter((d) => storedIds.includes(d.id))
            .map((d) => ({
              id: d.id,
              ...(d.data() as Omit<SupportTicketDoc, 'id'>),
            }));
          list.sort((a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt));
          setTickets(list);
        },
        () => {}
      );
      return () => unsub();
    }
  }, [uid]);

  useEffect(() => {
    if (!selectedTicketId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'support_tickets', selectedTicketId, 'messages'),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: SupportMessageDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SupportMessageDoc, 'id'>),
        }));
        list.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
        setMessages(list);
      },
      () => {}
    );
    return () => unsub();
  }, [selectedTicketId]);

  const handleAttachPhotos = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'new' | 'reply'
  ) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setError('');
    try {
      const encoded: string[] = [];
      for (const file of files) {
        const b64 = await compressImageToJpegBase64(file, 960, 0.72);
        encoded.push(b64);
      }
      if (target === 'new') {
        setPhotos((prev) => [...prev, ...encoded]);
      } else {
        setReplyPhotos((prev) => [...prev, ...encoded]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to process photo.');
    }
    e.target.value = '';
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim() || !email.trim()) return;
    setSubmitting(true);
    setError('');
    try {
      const ticketId = await createSupportTicket({
        userId: uid,
        email,
        name: name || email.split('@')[0] || 'Zynko User',
        subject,
        message,
        photoBase64List: photos,
      });
      if (!uid) {
        try {
          const prev: string[] = JSON.parse(localStorage.getItem(GUEST_TICKETS_KEY) || '[]');
          localStorage.setItem(GUEST_TICKETS_KEY, JSON.stringify([ticketId, ...prev]));
        } catch {
          // Ignore storage error
        }
      }
      setSubject('');
      setMessage('');
      setPhotos([]);
      setCreating(false);
      setSelectedTicketId(ticketId);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to submit ticket. Please sign in or check permissions.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicketId || (!replyText.trim() && replyPhotos.length === 0)) return;
    setSendingReply(true);
    setError('');
    try {
      await replySupportTicket({
        ticketId: selectedTicketId,
        senderId: uid || 'guest',
        senderName: userName || name || email || 'User',
        isOwner: false,
        text: replyText,
        photoBase64List: replyPhotos,
      });
      setReplyText('');
      setReplyPhotos([]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const activeTicket = tickets.find((t) => t.id === selectedTicketId);

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {selectedTicketId && (
              <button
                type="button"
                onClick={() => setSelectedTicketId(null)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <Headphones className="w-5 h-5" />
            <div>
              <h2 className="font-display font-bold text-base leading-tight">
                Zynko Customer Service
              </h2>
              <p className="text-[11px] text-white/80">
                Live support with unlimited photo attachments
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!creating && (
              <button
                type="button"
                onClick={() => {
                  setSelectedTicketId(null);
                  setCreating(true);
                }}
                className="px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-xs font-medium flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New Ticket
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close support"
              className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 zynko-scroll space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-600 dark:text-red-300">
              {error}
            </div>
          )}

          {creating ? (
            <form onSubmit={handleCreateTicket} className="space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">
                  Open a Support Ticket
                </h3>
                {tickets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    View My Tickets ({tickets.length})
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your Name"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-sm"
                />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Contact Email"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-sm"
                />
              </div>

              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject (e.g., Login issue, Account appeal, Bug report)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-sm"
              />

              <textarea
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe your issue in detail..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-sm resize-none"
              />

              {photos.length > 0 && (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {photos.map((b64, idx) => (
                    <div key={idx} className="relative rounded-xl overflow-hidden aspect-square">
                      <img
                        src={`data:image/jpeg;base64,${b64}`}
                        alt="Attachment"
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <label className="min-h-[42px] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer">
                  <ImageIcon className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Attach Photos ({photos.length})</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => handleAttachPhotos(e, 'new')}
                    className="hidden"
                  />
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  Submit Ticket
                </button>
              </div>
            </form>
          ) : selectedTicketId && activeTicket ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">
                    {activeTicket.subject}
                  </div>
                  <div className="text-xs text-zinc-500 mt-0.5">
                    Status: {activeTicket.status} · {formatRelativeTime(activeTicket.createdAt)}
                  </div>
                </div>
              </div>

              <div className="space-y-3 max-h-72 overflow-y-auto zynko-scroll pr-1">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.isOwner ? 'items-start' : 'items-end'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm space-y-2 ${
                        m.isOwner
                          ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                          : 'bg-gradient-to-r from-violet-600 to-blue-600 text-white'
                      }`}
                    >
                      <div className="text-[10px] opacity-75 font-medium">
                        {m.isOwner ? 'Zynko Support' : m.senderName}
                      </div>
                      {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}
                      {m.attachmentMediaIds && m.attachmentMediaIds.length > 0 && (
                        <div className="grid grid-cols-2 gap-1.5">
                          {m.attachmentMediaIds.map((mid) => (
                            <MediaRenderer
                              key={mid}
                              mediaId={mid}
                              onImageClick={onImageClick}
                              className="!max-h-36"
                            />
                          ))}
                        </div>
                      )}
                      {m.attachmentsInline && m.attachmentsInline.length > 0 && (
                        <div className="grid grid-cols-2 gap-1.5">
                          {m.attachmentsInline.map((b64, idx) => (
                            <img
                              key={idx}
                              src={`data:image/jpeg;base64,${b64}`}
                              alt="Attachment"
                              onClick={() => onImageClick?.(`data:image/jpeg;base64,${b64}`)}
                              className="w-full h-28 object-cover rounded-lg cursor-zoom-in"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {replyPhotos.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {replyPhotos.map((b64, i) => (
                    <div key={i} className="relative w-14 h-14 shrink-0 rounded-lg overflow-hidden">
                      <img
                        src={`data:image/jpeg;base64,${b64}`}
                        alt="Preview"
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setReplyPhotos((p) => p.filter((_, idx) => idx !== i))}
                        className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/75 text-white flex items-center justify-center"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleSendReply} className="flex items-center gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <label className="min-h-[42px] min-w-[42px] rounded-xl border border-zinc-200 dark:border-zinc-700 flex items-center justify-center cursor-pointer text-zinc-600 dark:text-zinc-300">
                  <ImageIcon className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => handleAttachPhotos(e, 'reply')}
                    className="hidden"
                  />
                </label>
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a reply..."
                  className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm"
                />
                <button
                  type="submit"
                  disabled={sendingReply || (!replyText.trim() && replyPhotos.length === 0)}
                  className="min-h-[42px] min-w-[42px] rounded-xl bg-indigo-600 text-white flex items-center justify-center disabled:opacity-45 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-2.5">
              {tickets.length === 0 ? (
                <div className="text-center py-8 text-sm text-zinc-500">
                  No support tickets yet.
                </div>
              ) : (
                tickets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTicketId(t.id)}
                    className="w-full p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 text-left flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                        {t.subject}
                      </div>
                      <div className="text-xs text-zinc-500 truncate mt-0.5">
                        {t.message}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                        {t.status}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {formatRelativeTime(t.updatedAt || t.createdAt)}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
