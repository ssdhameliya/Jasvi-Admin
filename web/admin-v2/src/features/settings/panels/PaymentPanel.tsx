import { ErpIcon, ErpInput, ErpSelect, FormField } from '../../../components/erp/ErpControls';
import { useLookupValues } from '../../../core/lookups/useLookups';
import { AssetCard } from './AssetCard';
import { getVal, type SettingsPanelProps } from './types';

const FALLBACK_ACCOUNT_TYPES = ['CURRENT', 'SAVINGS', 'OVERDRAFT', 'CC'];
const UPI_RE = /^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$/;
const ACC_RE = /^[0-9]{6,20}$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export function PaymentPanel({ values, draft, setField, saveImmediate }: SettingsPanelProps) {
  const accountTypesQuery = useLookupValues('ACCOUNT_TYPE');
  const currentAccType = getVal(values, draft, 'payment.accountType', '');
  const baseTypes =
    accountTypesQuery.data && accountTypesQuery.data.length > 0
      ? accountTypesQuery.data
      : FALLBACK_ACCOUNT_TYPES;
  // Preserve legacy configured value even if removed from Master Data
  const accountTypes = currentAccType && !baseTypes.includes(currentAccType) ? [currentAccType, ...baseTypes] : baseTypes;
  const upiVal = getVal(values, draft, 'payment.upiId').trim();
  const accVal = getVal(values, draft, 'payment.accountNumber').trim();
  const ifscVal = getVal(values, draft, 'payment.ifsc').trim().toUpperCase();
  const tolRaw = getVal(values, draft, 'payment.bankMatchRoundingTolerance', '1.00');
  const tolNum = Number(tolRaw);
  const tolInvalid = tolRaw.trim() !== '' && (!Number.isFinite(tolNum) || tolNum < 0 || tolNum > 5);
  const upiInvalid = upiVal !== '' && !UPI_RE.test(upiVal);
  const accInvalid = accVal !== '' && !ACC_RE.test(accVal);
  const ifscInvalid = ifscVal !== '' && !IFSC_RE.test(ifscVal);

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 font-bold text-sm">
            <ErpIcon name="payment" size={16} tone="teal" />
            <span>Payment &amp; Bank</span>
          </div>
          <p className="erp-field-hint m-0">Details used on invoices, payment messages, and UPI/GPay links.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <FormField label="UPI ID" icon="qr" htmlFor="pay-upi" error={upiInvalid ? 'Invalid UPI ID format (e.g. company@bank)' : undefined}>
            <ErpInput id="pay-upi" value={getVal(values, draft, 'payment.upiId')} placeholder="company@bank" onChange={(e) => setField('payment.upiId', e.target.value)} />
          </FormField>
          <FormField label="Account Holder Name" icon="customer" htmlFor="pay-holder">
            <ErpInput id="pay-holder" value={getVal(values, draft, 'payment.accountHolder')} placeholder="Enter account holder" onChange={(e) => setField('payment.accountHolder', e.target.value)} />
          </FormField>
          <FormField label="Bank Name" icon="bank" htmlFor="pay-bank">
            <ErpInput id="pay-bank" value={getVal(values, draft, 'payment.bankName')} placeholder="Enter bank name" onChange={(e) => setField('payment.bankName', e.target.value)} />
          </FormField>

          <FormField label="Account Number" icon="payment" htmlFor="pay-accno" error={accInvalid ? 'Must be 6–20 digits' : undefined}>
            <ErpInput id="pay-accno" value={getVal(values, draft, 'payment.accountNumber')} placeholder="Enter account number" onChange={(e) => setField('payment.accountNumber', e.target.value)} />
          </FormField>
          <FormField label="IFSC Code" icon="key" htmlFor="pay-ifsc" error={ifscInvalid ? 'Invalid IFSC (e.g. IDFB0010123)' : undefined}>
            <ErpInput id="pay-ifsc" value={getVal(values, draft, 'payment.ifsc')} placeholder="Example: IDFB0010123" onChange={(e) => setField('payment.ifsc', e.target.value.toUpperCase())} />
          </FormField>
          <FormField label="Branch" icon="company" htmlFor="pay-branch">
            <ErpInput id="pay-branch" value={getVal(values, draft, 'payment.branch')} placeholder="Enter branch name" onChange={(e) => setField('payment.branch', e.target.value)} />
          </FormField>

          <FormField label="Account Type" icon="wallet" htmlFor="pay-acctype" hint="Values come from Master Data → Account Type">
            <ErpSelect id="pay-acctype" value={currentAccType || 'CURRENT'} onChange={(e) => setField('payment.accountType', e.target.value)}>
              {accountTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </ErpSelect>
          </FormField>
          <FormField
            label="Round-off Tolerance (₹)"
            icon="reconcile"
            htmlFor="pay-tol"
            hint="Auto-reconciliation tolerance (₹0.00 to ₹5.00)"
            error={tolInvalid ? 'Must be between 0.00 and 5.00' : undefined}
          >
            <ErpInput id="pay-tol" type="number" min={0} max={5} step="0.01" value={tolRaw} placeholder="1.00" onChange={(e) => setField('payment.bankMatchRoundingTolerance', e.target.value)} />
          </FormField>
          <div className="erp-settings-impact self-center">
            <div className="font-semibold mb-0.5">Bank Reconciliation Match</div>
            Allows closing residual difference up to tolerance as an explicit round-off adjustment.
          </div>
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex items-center gap-2 font-bold text-sm">
          <ErpIcon name="qr" size={16} tone="purple" />
          <span>UPI Payment QR Code</span>
        </div>
        <AssetCard
          title="UPI Payment QR Image"
          purpose="Printed beside bank details on invoices, quotations, and receipts with UPI payload."
          resourceKey="payment.qrImagePath"
          configuredPath={values['payment.qrImagePath']}
          emptyText="No QR image selected"
          onUploaded={(name) => saveImmediate('payment.qrImagePath', name)}
          onRemoved={() => saveImmediate('payment.qrImagePath', '')}
        />
      </div>
    </div>
  );
}
