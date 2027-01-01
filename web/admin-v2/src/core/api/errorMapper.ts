/**
 * Centralized error & staging envelope mapper matching ApiExceptionHandler.java
 * and SecurityConfig.java in Jasvi-Desktop v12.0.24.
 */

export interface ServerEnvelope {
  status: number;
  code: string;
  message: string;
  details?: unknown;
  requestId?: number | string;
  module?: string;
  incidentTicketId?: string | null;
  lockStatusToken?: string | null;
  statusToken?: string | null;
}

export type MappedErrorAction =
  | 'REAUTH_MODAL'
  | 'PERMISSION_BANNER'
  | 'CONFLICT_RELOAD'
  | 'MAKER_CHECKER_STAGED'
  | 'TOAST_ERROR';

export interface MappedApiOutcome {
  status: number;
  code: string;
  userMessage: string;
  action: MappedErrorAction;
  requestId?: number | string;
  module?: string;
  incidentTicketId?: string | null;
  lockStatusToken?: string | null;
  retryable: boolean;
}

const CODE_MESSAGES: Record<string, { message: string; action: MappedErrorAction; retryable: boolean }> = {
  AUTH_PERMISSION_DENIED: {
    message: 'You do not have permission to perform this action.',
    action: 'PERMISSION_BANNER',
    retryable: false,
  },
  CONCURRENT_EDIT: {
    message: 'This record was updated by another user. Reload the latest version before saving.',
    action: 'CONFLICT_RELOAD',
    retryable: true,
  },
  MC_PENDING_APPROVAL: {
    message: 'Submitted for Maker/Checker approval.',
    action: 'MAKER_CHECKER_STAGED',
    retryable: false,
  },
  BUSINESS_CONFLICT: {
    message: 'This operation conflicts with existing ERP data.',
    action: 'TOAST_ERROR',
    retryable: false,
  },
  DATA_INTEGRITY_VIOLATION: {
    message: 'Database constraint violation (duplicate or linked record).',
    action: 'TOAST_ERROR',
    retryable: false,
  },
  VALIDATION_FAILED: {
    message: 'Please review the highlighted fields and try again.',
    action: 'TOAST_ERROR',
    retryable: false,
  },
  BAD_REQUEST: {
    message: 'Invalid request parameters.',
    action: 'TOAST_ERROR',
    retryable: false,
  },
  ATTACHMENT_UNAVAILABLE: {
    message: 'The attachment file is not available in managed storage.',
    action: 'TOAST_ERROR',
    retryable: false,
  },
  EMAIL_DELIVERY_UNAVAILABLE: {
    message: 'Email delivery service is currently unavailable.',
    action: 'TOAST_ERROR',
    retryable: true,
  },
  SERVER_ERROR: {
    message: 'Unexpected server error. Please retry or check System Diagnostics.',
    action: 'TOAST_ERROR',
    retryable: true,
  },
};

export function mapApiOutcome(envelope: Partial<ServerEnvelope>, fallbackStatus = 500): MappedApiOutcome {
  const status = typeof envelope.status === 'number' ? envelope.status : fallbackStatus;
  const code = (envelope.code ?? '').trim().toUpperCase() || (status === 401 ? 'TOKEN_INVALID' : 'SERVER_ERROR');

  const lockFields = {
    incidentTicketId: envelope.incidentTicketId ?? null,
    lockStatusToken: envelope.lockStatusToken ?? envelope.statusToken ?? null,
  };

  if (status === 401) {
    return {
      status,
      code,
      userMessage: envelope.message || 'Your session expired. Re-authenticate to keep working without losing changes.',
      action: 'REAUTH_MODAL',
      ...lockFields,
      retryable: true,
    };
  }

  if (status === 202 || code === 'MC_PENDING_APPROVAL') {
    return {
      status: 202,
      code: 'MC_PENDING_APPROVAL',
      userMessage: envelope.message || 'Sent for Maker/Checker approval.',
      action: 'MAKER_CHECKER_STAGED',
      requestId: envelope.requestId,
      module: envelope.module,
      retryable: false,
    };
  }

  const rule = CODE_MESSAGES[code];
  if (rule) {
    return {
      status,
      code,
      userMessage: envelope.message || rule.message,
      action: rule.action,
      ...lockFields,
      retryable: rule.retryable,
    };
  }

  const fallbackMsg =
    status === 403
      ? 'You do not have permission to perform this action.'
      : 'Unexpected server error. Please retry or check System Diagnostics.';
  return {
    status,
    code,
    userMessage: envelope.message || fallbackMsg,
    action: status === 403 ? 'PERMISSION_BANNER' : status === 409 ? 'CONFLICT_RELOAD' : 'TOAST_ERROR',
    ...lockFields,
    retryable: status >= 500 || status === 409,
  };
}

export class ErpApiError extends Error {
  public readonly outcome: MappedApiOutcome;
  constructor(outcome: MappedApiOutcome) {
    super(outcome.userMessage);
    this.name = 'ErpApiError';
    this.outcome = outcome;
  }
}
