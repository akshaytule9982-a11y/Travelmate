import React, { useState } from 'react';
import { 
  FileText, 
  Plus, 
  Trash2, 
  Copy, 
  Check, 
  Plane, 
  Hotel, 
  Train, 
  Car, 
  ShieldCheck, 
  Ticket, 
  Printer, 
  Download,
  Calendar,
  Building
} from 'lucide-react';
import { Trip, TravelDocument } from '../types/travel';

interface DocumentsTabProps {
  trip: Trip;
  onUpdateTrip: (updated: Trip) => void;
}

const TYPE_ICONS: Record<string, { icon: any; color: string; bg: string }> = {
  Flight: { icon: Plane, color: 'text-blue-600', bg: 'bg-blue-50 text-blue-700' },
  Hotel: { icon: Hotel, color: 'text-purple-600', bg: 'bg-purple-50 text-purple-700' },
  Train: { icon: Train, color: 'text-amber-600', bg: 'bg-amber-50 text-amber-700' },
  Car: { icon: Car, color: 'text-emerald-600', bg: 'bg-emerald-50 text-emerald-700' },
  Insurance: { icon: ShieldCheck, color: 'text-rose-600', bg: 'bg-rose-50 text-rose-700' },
  Ticket: { icon: Ticket, color: 'text-indigo-600', bg: 'bg-indigo-50 text-indigo-700' },
  Other: { icon: FileText, color: 'text-slate-600', bg: 'bg-slate-50 text-slate-700' }
};

export const DocumentsTab: React.FC<DocumentsTabProps> = ({ trip, onUpdateTrip }) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // New Doc Form
  const [docType, setDocType] = useState<TravelDocument['type']>('Flight');
  const [title, setTitle] = useState('');
  const [confirmationCode, setConfirmationCode] = useState('');
  const [provider, setProvider] = useState('');
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');

  const handleCopyCode = (id: string, code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDelete = (id: string) => {
    onUpdateTrip({
      ...trip,
      documents: trip.documents.filter(d => d.id !== id)
    });
  };

  const handleAddDocument = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !confirmationCode.trim()) return;

    const newDoc: TravelDocument = {
      id: `doc-${Date.now()}`,
      type: docType,
      title: title.trim(),
      confirmationCode: confirmationCode.trim(),
      provider: provider.trim() || docType,
      date: date.trim() || trip.startDate,
      notes: notes.trim()
    };

    onUpdateTrip({
      ...trip,
      documents: [...trip.documents, newDoc]
    });

    setIsAddModalOpen(false);
    setTitle('');
    setConfirmationCode('');
    setProvider('');
    setDate('');
    setNotes('');
  };

  const handlePrintSummary = () => {
    window.print();
  };

  const handleExportJSON = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(trip, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `${trip.destination.toLowerCase().replace(/[^a-z0-9]/g, '_')}_travelmate_plan.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold text-slate-900 font-heading">
            Travel Vault & Booking References
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Store confirmation numbers, PNRs, e-tickets, and policy numbers safely offline.
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={handleExportJSON}
            className="px-3.5 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition-all flex items-center space-x-1.5"
            title="Export full trip backup JSON"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export JSON</span>
          </button>

          <button
            onClick={handlePrintSummary}
            className="px-3.5 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition-all flex items-center space-x-1.5"
            title="Print or save as PDF"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Print / PDF</span>
          </button>

          <button
            onClick={() => setIsAddModalOpen(true)}
            className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl shadow-xs flex items-center space-x-1.5 active:scale-95 transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Add Document</span>
          </button>
        </div>
      </div>

      {/* Documents Grid */}
      {trip.documents.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-2xl border border-dashed border-slate-200 p-8">
          <div className="w-12 h-12 bg-teal-50 text-teal-600 rounded-full flex items-center justify-center mx-auto mb-3">
            <FileText className="w-6 h-6" />
          </div>
          <h4 className="font-bold text-slate-800 text-sm">No bookings added yet</h4>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
            Store your airline booking code (PNR), hotel reservation ID, and travel insurance policy here for instant access without internet.
          </p>
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="mt-4 px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold inline-flex items-center space-x-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add Booking Reference</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {trip.documents.map((doc) => {
            const typeInfo = TYPE_ICONS[doc.type] || TYPE_ICONS.Other;
            const Icon = typeInfo.icon;

            return (
              <div
                key={doc.id}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full ${typeInfo.bg}`}>
                      <Icon className="w-3.5 h-3.5" />
                      {doc.type}
                    </span>

                    <button
                      onClick={() => handleDelete(doc.id)}
                      title="Delete document"
                      className="p-1 text-slate-300 hover:text-rose-500 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <h4 className="text-base font-bold text-slate-900 mt-1">{doc.title}</h4>

                  <div className="flex items-center gap-3 text-xs text-slate-500 mt-1">
                    {doc.provider && (
                      <span className="flex items-center gap-1">
                        <Building className="w-3 h-3 text-slate-400" />
                        {doc.provider}
                      </span>
                    )}
                    {doc.date && (
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        {doc.date}
                      </span>
                    )}
                  </div>

                  {doc.notes && (
                    <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100 mt-3">
                      {doc.notes}
                    </p>
                  )}
                </div>

                {/* Confirmation Code Card with 1-click copy */}
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between bg-slate-50 p-3 rounded-xl">
                  <div>
                    <span className="block text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                      Confirmation / Booking Code
                    </span>
                    <span className="text-sm font-mono font-extrabold text-slate-900">
                      {doc.confirmationCode}
                    </span>
                  </div>

                  <button
                    onClick={() => handleCopyCode(doc.id, doc.confirmationCode)}
                    className="px-3 py-1.5 bg-white border border-slate-200 hover:border-teal-400 hover:text-teal-700 text-slate-700 text-xs font-semibold rounded-lg shadow-2xs flex items-center space-x-1 transition-all"
                  >
                    {copiedId === doc.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-slate-500" />
                        <span>Copy Code</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Document Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-100 overflow-hidden">
            <div className="bg-gradient-to-r from-teal-600 to-emerald-600 p-5 text-white flex items-center justify-between">
              <h3 className="text-lg font-bold font-heading">Add Booking / Pass</h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddDocument} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Type</label>
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 font-medium"
                  >
                    {Object.keys(TYPE_ICONS).map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Provider / Airline</label>
                  <input
                    type="text"
                    placeholder="e.g. Delta, Hilton, JR Pass"
                    value={provider}
                    onChange={(e) => setProvider(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Document Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Tokyo Inbound Flight, Hotel Reservation"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Confirmation Code *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. DL-8849A"
                    value={confirmationCode}
                    onChange={(e) => setConfirmationCode(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Date / Time</label>
                  <input
                    type="text"
                    placeholder="e.g. Nov 4, 14:30"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Notes / Details</label>
                <textarea
                  rows={2}
                  placeholder="e.g. Terminal 2, breakfast included, cancellation deadline Nov 1"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold shadow-sm"
                >
                  Save Booking
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
