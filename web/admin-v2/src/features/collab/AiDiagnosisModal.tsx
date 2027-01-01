import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ErpButton, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../core/api/httpClient';

/**
 * 1:1 Web counterpart to Jasvi-Desktop AiDiagnosisDialog.java.
 * Sends live diagnostic/error context to POST /api/ai/chat for root-cause guidance.
 */
export function AiDiagnosisModal({
  open,
  title = 'AI Root-Cause Diagnosis',
  initialContext = '',
  onClose,
}: {
  open: boolean;
  title?: string;
  initialContext?: string;
  onClose: () => void;
}) {
  const [context, setContext] = useState(initialContext);
  const [answer, setAnswer] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setContext(initialContext);
    setAnswer(null);
  }, [open, initialContext]);

  const diagnoseMut = useMutation({
    mutationFn: async () => {
      const prompt = [
        'Analyze this Jasvi ERP diagnostic/error event and provide: (1) likely root cause, (2) immediate safe fix steps, and (3) what to verify.',
        '',
        context.trim(),
      ].join('\n');
      const res = await apiRequest<{ reply?: string; message?: string; response?: string }>('/api/ai/chat', {
        method: 'POST',
        body: { message: prompt },
      });
      return res.data?.reply ?? res.data?.response ?? res.data?.message ?? 'No diagnosis returned.';
    },
    onSuccess: (text) => setAnswer(text),
  });

  return (
    <ModalFrame
      open={open}
      size="lg"
      tone="security"
      kicker="AI DIAGNOSTICS ASSISTANT"
      icon="ai"
      title={title}
      subtitle="Grounded troubleshooting analysis via your configured ERP AI engine"
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <ErpButton roleVariant="ghost" onClick={onClose}>Close</ErpButton>
          <ErpButton
            roleVariant="primary"
            icon="ai"
            disabled={!context.trim() || diagnoseMut.isPending}
            onClick={() => diagnoseMut.mutate()}
          >
            {diagnoseMut.isPending ? 'Analyzing...' : 'Analyze with AI'}
          </ErpButton>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        <FormField label="Error / Event Context" icon="diagnostic" htmlFor="ai-diag-ctx">
          <ErpTextarea id="ai-diag-ctx" rows={5} value={context} onChange={(e) => setContext(e.target.value)} placeholder="Paste error log, stack trace, or symptom..." />
        </FormField>
        {diagnoseMut.isError ? (
          <div className="erp-card p-3 erp-tone-danger">
            AI Diagnosis failed: {diagnoseMut.error instanceof Error ? diagnoseMut.error.message : 'Service unavailable'}
          </div>
        ) : null}
        {answer ? (
          <div className="erp-card p-3 space-y-2">
            <StatusBadge status="Diagnosis Complete" tone="success" />
            <p className="erp-modal-message">{answer}</p>
          </div>
        ) : null}
      </div>
    </ModalFrame>
  );
}
