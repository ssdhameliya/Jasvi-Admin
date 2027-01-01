import { useEffect, useState } from 'react';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useToast } from '../../../components/erp/ToastProvider';
import {
  EMAIL_FORMAT_MODE_KEY,
  TEMPLATE_CATALOG,
  buildCompanyEmailBranding,
  buildExecutiveEmailHtml,
  buildSampleTokens,
  emailBodyKey,
  emailFormatKey,
  emailSignatureKey,
  emailSubjectKey,
  resolveTemplateSpec,
  substituteTokens,
  whatsappBodyKey,
  whatsappSignatureKey,
  type EmailFormatMode,
  type SignatureAttachMode,
} from '../../../core/comms/templateEngine';
import { formatBusinessDate, todayBusinessIso } from '../../../core/clock/businessClock';
import { useSettings } from '../../../core/settings/settingsStore';

export function TemplatesStudioModal({
  open,
  channel,
  onClose,
  values,
  draft,
  setField,
  saveImmediate,
}: {
  open: boolean;
  channel: 'EMAIL' | 'WHATSAPP';
  onClose: () => void;
  values: Record<string, string>;
  draft: Record<string, string>;
  setField: (key: string, value: string) => void;
  saveImmediate: (key: string, value: string) => void;
}) {
  const { pushToast } = useToast();
  const { state: settings } = useSettings();
  const isEmail = channel === 'EMAIL';

  const allSpecs = TEMPLATE_CATALOG.filter((t) => (isEmail ? t.supportsEmail : t.supportsWhatsapp));
  const categories = Array.from(new Set(allSpecs.map((t) => t.category)));
  const [catFilter, setCatFilter] = useState<string>('ALL');
  const [tplSearch, setTplSearch] = useState<string>('');
  const specs = allSpecs.filter((t) => {
    if (catFilter !== 'ALL' && t.category !== catFilter) return false;
    const q = tplSearch.trim().toLowerCase();
    return !q || `${t.displayName} ${t.key} ${t.category}`.toLowerCase().includes(q);
  });
  const [selectedKey, setSelectedKey] = useState(allSpecs[0]?.key ?? 'sale');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [formatMode, setFormatMode] = useState<EmailFormatMode>('INHERIT');
  const [sigMode, setSigMode] = useState<SignatureAttachMode>('INHERIT');
  const [previewTab, setPreviewTab] = useState<'EDIT' | 'PREVIEW'>('EDIT');

  const spec = allSpecs.find((s) => s.key === selectedKey) ?? resolveTemplateSpec(allSpecs[0]?.key);
  const readVal = (key: string, fallback = '') => draft[key] ?? values[key] ?? fallback;
  const sampleTokens = buildSampleTokens(
    settings.companyName,
    formatBusinessDate(todayBusinessIso()),
    readVal('email.signature', `Regards,\n${settings.companyName}`)
  );

  useEffect(() => {
    if (!open) return;
    if (isEmail) {
      setSubject(readVal(emailSubjectKey(spec.key), spec.defaultEmailSubject));
      setBody(readVal(emailBodyKey(spec.key), spec.defaultEmailBody));
      setFormatMode((readVal(emailFormatKey(spec.key), 'INHERIT') as EmailFormatMode) || 'INHERIT');
      setSigMode((readVal(emailSignatureKey(spec.key), 'INHERIT') as SignatureAttachMode) || 'INHERIT');
    } else {
      setSubject('');
      setBody(readVal(whatsappBodyKey(spec.key), spec.defaultWhatsappBody));
      setFormatMode('INHERIT');
      setSigMode((readVal(whatsappSignatureKey(spec.key), 'INHERIT') as SignatureAttachMode) || 'INHERIT');
    }
    setPreviewTab('EDIT');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedKey, channel]);

  const handleSaveTemplate = () => {
    if (isEmail) {
      setField(emailSubjectKey(spec.key), subject);
      setField(emailBodyKey(spec.key), body);
      setField(emailFormatKey(spec.key), formatMode);
      setField(emailSignatureKey(spec.key), sigMode);
      saveImmediate(emailSubjectKey(spec.key), subject);
      saveImmediate(emailBodyKey(spec.key), body);
      saveImmediate(emailFormatKey(spec.key), formatMode);
      saveImmediate(emailSignatureKey(spec.key), sigMode);
    } else {
      setField(whatsappBodyKey(spec.key), body);
      setField(whatsappSignatureKey(spec.key), sigMode);
      saveImmediate(whatsappBodyKey(spec.key), body);
      saveImmediate(whatsappSignatureKey(spec.key), sigMode);
    }
    pushToast({ tone: 'success', title: `${isEmail ? 'Email' : 'WhatsApp'} Template Saved`, body: `${spec.displayName} (synced with Desktop)` });
  };

  const handleResetDefault = () => {
    if (isEmail) {
      setSubject(spec.defaultEmailSubject);
      setBody(spec.defaultEmailBody);
      setFormatMode('INHERIT');
      setSigMode('INHERIT');
    } else {
      setBody(spec.defaultWhatsappBody);
      setSigMode('INHERIT');
    }
    pushToast({ tone: 'info', title: 'Reset to Default', body: 'Click Save Template to persist.' });
  };

  const sampleHtmlStr = () => {
    const effMode: 'HTML' | 'STANDARD' =
      formatMode === 'HTML' || formatMode === 'STANDARD'
        ? formatMode
        : readVal(EMAIL_FORMAT_MODE_KEY, 'HTML') === 'STANDARD'
          ? 'STANDARD'
          : 'HTML';
    return buildExecutiveEmailHtml({
      ...buildCompanyEmailBranding((k, f) => readVal(k, f ?? ''), settings.companyName),
      entityType: spec.key.toUpperCase(),
      referenceNo: sampleTokens.DocumentNo ?? 'DOC/001',
      recipient: sampleTokens.AdminEmail ?? 'customer@example.com',
      partyName: sampleTokens.CustomerName ?? sampleTokens.PartyName ?? 'Valued Client',
      documentDate: sampleTokens.DocumentDate,
      dueDate: sampleTokens.DueDate,
      totalAmount: sampleTokens.TotalAmount,
      paidAmount: sampleTokens.PaidAmount,
      balanceAmount: sampleTokens.BalanceAmount,
      statusBadge: spec.key.includes('payment') ? 'RECEIVED' : 'OFFICIAL',
      subject: substituteTokens(subject, sampleTokens),
      body: substituteTokens(body, sampleTokens),
      formatMode: effMode,
    });
  };

  const sampleHtml = () => {
    const url = URL.createObjectURL(new Blob([sampleHtmlStr()], { type: 'text/html;charset=utf-8' }));
    window.open(url, '_blank', 'noopener');
  };

  return (
    <ModalFrame
      open={open}
      size="workspace"
      title={isEmail ? 'Email Templates Studio' : 'WhatsApp Templates Studio'}
      subtitle="Shared PostgreSQL templates synced live with Jasvi-Desktop • click any token to insert"
      icon={isEmail ? 'email' : 'whatsapp'}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap justify-between gap-2 w-full">
          <ErpButton roleVariant="secondary" size="sm" onClick={handleResetDefault}>Reset Default</ErpButton>
          <div className="flex gap-2">
            {isEmail ? <ErpButton roleVariant="secondary" size="sm" icon="view" onClick={sampleHtml}>Preview HTML Card</ErpButton> : null}
            <ErpButton roleVariant="ghost" size="sm" onClick={onClose}>Close</ErpButton>
            <ErpButton roleVariant="save" size="sm" icon="save" onClick={handleSaveTemplate}>Save Template</ErpButton>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 text-xs">
        <div className="erp-card p-3 space-y-2 max-h-[70vh] overflow-y-auto">
          <div className="font-bold text-sm">Templates ({specs.length} / {allSpecs.length})</div>
          <ErpInput placeholder="Search template..." value={tplSearch} onChange={(e) => setTplSearch(e.target.value)} />
          <ErpSelect value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
            <option value="ALL">All Categories</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </ErpSelect>
          <div className="space-y-1">
            {specs.map((s) => (
              <ErpButton
                key={s.key}
                size="sm"
                roleVariant={selectedKey === s.key ? 'primary' : 'ghost'}
                className="w-full justify-start"
                onClick={() => setSelectedKey(s.key)}
              >
                {s.displayName}
              </ErpButton>
            ))}
          </div>
        </div>

        <div className="lg:col-span-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-extrabold">{spec.displayName}</div>
              <div className="erp-fg-neutral">{spec.category} • Key: <span className="erp-mono">{spec.key}</span></div>
            </div>
            <div className="flex gap-2">
              <ErpButton size="sm" roleVariant={previewTab === 'EDIT' ? 'primary' : 'ghost'} icon="edit" onClick={() => setPreviewTab('EDIT')}>Edit</ErpButton>
              <ErpButton size="sm" roleVariant={previewTab === 'PREVIEW' ? 'primary' : 'ghost'} icon="view" onClick={() => setPreviewTab('PREVIEW')}>Live Preview</ErpButton>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {isEmail ? (
              <FormField label="Email Format Mode" htmlFor="ts-fmt">
                <ErpSelect id="ts-fmt" value={formatMode} onChange={(e) => setFormatMode(e.target.value as EmailFormatMode)}>
                  <option value="INHERIT">Inherit Company Default</option>
                  <option value="HTML">HTML Card View</option>
                  <option value="STANDARD">Standard Plain Text</option>
                </ErpSelect>
              </FormField>
            ) : null}
            <FormField label="Signature Policy" htmlFor="ts-sig">
              <ErpSelect id="ts-sig" value={sigMode} onChange={(e) => setSigMode(e.target.value as SignatureAttachMode)}>
                <option value="INHERIT">Inherit Global Default</option>
                <option value="ON">Always ON</option>
                <option value="OFF">Always OFF</option>
              </ErpSelect>
            </FormField>
          </div>

          <div className="flex flex-wrap gap-1.5 items-center">
            <span className="erp-fg-neutral font-semibold">Tokens:</span>
            {spec.tokens.map((tok) => (
              <ErpButton key={tok} size="sm" roleVariant="ghost" onClick={() => setBody((p) => `${p}${tok}`)}>
                <span className="erp-mono">{tok}</span>
              </ErpButton>
            ))}
          </div>

          {previewTab === 'EDIT' ? (
            <div className="space-y-3">
              {isEmail ? (
                <FormField label="Subject Line" required htmlFor="ts-sub">
                  <ErpInput id="ts-sub" value={subject} onChange={(e) => setSubject(e.target.value)} />
                </FormField>
              ) : null}
              <FormField label="Message Body" required htmlFor="ts-body">
                <ErpTextarea id="ts-body" rows={11} value={body} onChange={(e) => setBody(e.target.value)} />
              </FormField>
            </div>
          ) : isEmail ? (
            <iframe
              title={`Template Preview — ${spec.displayName}`}
              sandbox=""
              className="erp-email-preview-frame"
              srcDoc={sampleHtmlStr()}
            />
          ) : (
            <div className="erp-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-base font-extrabold">{settings.companyName}</div>
                  <div className="erp-fg-neutral">WhatsApp Preview • Signature: {sigMode}</div>
                </div>
                <StatusBadge status={spec.key.toUpperCase()} tone="indigo" />
              </div>
              <div className="whitespace-pre-wrap leading-relaxed">{substituteTokens(body, sampleTokens)}</div>
            </div>
          )}
        </div>
      </div>
    </ModalFrame>
  );
}
