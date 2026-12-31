import { ErpIcon, ErpInput, ErpSelect, ErpTextarea, FormField } from '../../../components/erp/ErpControls';
import { useLookupValues } from '../../../core/lookups/useLookups';
import { AssetCard } from './AssetCard';
import { getVal, type SettingsPanelProps } from './types';

const FALLBACK_CURRENCIES = ['INR - Indian Rupee', 'USD - US Dollar', 'EUR - Euro', 'GBP - British Pound', 'AED - UAE Dirham'];
const FALLBACK_TIMEZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'UTC'];
const FALLBACK_DATE_FORMATS = ['dd/MM/yyyy', 'dd-MM-yyyy', 'yyyy-MM-dd', 'MM/dd/yyyy', 'dd MMM yyyy'];
const FALLBACK_TIME_FORMATS = ['hh:mm a', 'hh:mm:ss a', 'HH:mm', 'HH:mm:ss'];
const QR_MODES = [
  { value: 'CHALLENGE_REQUIRED', label: 'Verify Before Showing Items (Recommended)' },
  { value: 'MASKED_LOGISTICS_ONLY', label: 'Courier View Only (Hide Items Forever)' },
  { value: 'DISABLED', label: 'Turn Off Public QR Scanning' },
  { value: 'OPEN_MANIFEST', label: 'Open View (Show Items Without Lock)' },
];

export function InvoicePanel({ values, draft, setField, saveImmediate }: SettingsPanelProps) {
  const currenciesQuery = useLookupValues('CURRENCY');
  const timeZonesQuery = useLookupValues('TIME_ZONE');
  const dateFormatsQuery = useLookupValues('DATE_FORMAT');
  const timeFormatsQuery = useLookupValues('TIME_FORMAT');

  const currencies = currenciesQuery.data?.length ? currenciesQuery.data : FALLBACK_CURRENCIES;
  const timeZones = timeZonesQuery.data?.length ? timeZonesQuery.data : FALLBACK_TIMEZONES;
  const dateFormats = dateFormatsQuery.data?.length ? dateFormatsQuery.data : FALLBACK_DATE_FORMATS;
  const timeFormats = timeFormatsQuery.data?.length ? timeFormatsQuery.data : FALLBACK_TIME_FORMATS;
  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 font-bold text-sm">
            <ErpIcon name="sales" size={16} tone="orange" />
            <span>Invoice &amp; Delivery</span>
          </div>
          <p className="erp-field-hint m-0">
            Company address, invoice identity, regional formatting (stored under canonical company.* keys), and dispatch QR privacy defaults.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="Company Address" icon="company" htmlFor="inv-addr">
            <ErpTextarea id="inv-addr" rows={3} value={getVal(values, draft, 'company.address')} onChange={(e) => setField('company.address', e.target.value)} />
          </FormField>
          <FormField label="Default Ship-to Address" icon="challan" htmlFor="inv-ship">
            <ErpTextarea id="inv-ship" rows={3} value={getVal(values, draft, 'company.shipAddress')} onChange={(e) => setField('company.shipAddress', e.target.value)} />
          </FormField>

          <FormField label="State / Place of Supply" icon="warehouse" htmlFor="inv-state">
            <ErpInput id="inv-state" value={getVal(values, draft, 'company.state')} placeholder="Gujarat (24)" onChange={(e) => setField('company.state', e.target.value)} />
          </FormField>
          <FormField label="Currency" icon="amount" htmlFor="inv-curr">
            <ErpSelect id="inv-curr" value={getVal(values, draft, 'company.currency', 'INR - Indian Rupee')} onChange={(e) => setField('company.currency', e.target.value)}>
              {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
            </ErpSelect>
          </FormField>

          <FormField label="Time Zone" icon="clock" htmlFor="inv-tz">
            <ErpSelect id="inv-tz" value={getVal(values, draft, 'company.timeZone', 'Asia/Kolkata')} onChange={(e) => setField('company.timeZone', e.target.value)}>
              {timeZones.map((z) => <option key={z} value={z}>{z}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Date Format" icon="calendar" htmlFor="inv-df">
            <ErpSelect id="inv-df" value={getVal(values, draft, 'company.dateFormat', 'dd/MM/yyyy')} onChange={(e) => setField('company.dateFormat', e.target.value)}>
              {dateFormats.map((f) => <option key={f} value={f}>{f}</option>)}
            </ErpSelect>
          </FormField>

          <FormField label="Time Format / Timestamp" icon="clock" htmlFor="inv-tf">
            <ErpSelect id="inv-tf" value={getVal(values, draft, 'company.timeFormat', 'hh:mm a')} onChange={(e) => setField('company.timeFormat', e.target.value)}>
              {timeFormats.map((f) => <option key={f} value={f}>{f}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Company Website" icon="link" htmlFor="inv-web">
            <ErpInput id="inv-web" value={getVal(values, draft, 'company.website')} placeholder="www.company.com" onChange={(e) => setField('company.website', e.target.value)} />
          </FormField>

          <FormField label="Business Tagline" icon="tag" htmlFor="inv-tag">
            <ErpInput id="inv-tag" value={getVal(values, draft, 'company.tagline', 'Business Solution - Simplified')} placeholder="Enter business tagline" onChange={(e) => setField('company.tagline', e.target.value)} />
          </FormField>
          <FormField label="Public URL for HTML View" icon="link" htmlFor="inv-puburl">
            <ErpInput id="inv-puburl" value={getVal(values, draft, 'company.publicPortalUrl')} placeholder="https://api.jasviindustries.in" onChange={(e) => setField('company.publicPortalUrl', e.target.value.replace(/\/+$/, ''))} />
          </FormField>

          <FormField
            label="Dispatch QR Privacy Mode"
            icon="qr"
            htmlFor="inv-qrmode"
            hint="Controls whether phone QR scans hide box items or require Customer Mobile / Staff PIN."
          >
            <ErpSelect id="inv-qrmode" value={getVal(values, draft, 'business.dispatch.qr.mode', 'CHALLENGE_REQUIRED')} onChange={(e) => setField('business.dispatch.qr.mode', e.target.value)}>
              {QR_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </ErpSelect>
          </FormField>
          <FormField
            label="Staff Dispatch QR PIN"
            icon="lock"
            htmlFor="inv-qrpin"
            hint="Optional 4–8 digit unlock PIN for staff to view full box items on mobile."
          >
            <ErpInput id="inv-qrpin" type="password" value={getVal(values, draft, 'business.dispatch.qr.accessCode')} placeholder="Optional 4-8 digit unlock PIN" onChange={(e) => setField('business.dispatch.qr.accessCode', e.target.value)} />
          </FormField>

          <div className="md:col-span-2">
            <FormField label="Invoice Terms" icon="ledger" htmlFor="inv-terms">
              <ErpTextarea id="inv-terms" rows={4} value={getVal(values, draft, 'company.terms')} onChange={(e) => setField('company.terms', e.target.value)} />
            </FormField>
          </div>
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex items-center gap-2 font-bold text-sm">
          <ErpIcon name="attachment" size={16} tone="purple" />
          <span>Branding, Logo &amp; Signature</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <AssetCard
            title="Invoice Logo"
            purpose="Invoices, quotations, returns and generated PDFs • PNG preferred"
            resourceKey="company.logoPath"
            configuredPath={values['company.logoPath']}
            emptyText="No logo selected"
            onUploaded={(name) => saveImmediate('company.logoPath', name)}
            onRemoved={() => saveImmediate('company.logoPath', '')}
          />
          <AssetCard
            title="Authorized Signature"
            purpose="Authorized sign-off on supported business documents • Transparent PNG preferred"
            resourceKey="company.signaturePath"
            configuredPath={values['company.signaturePath']}
            emptyText="No signature selected"
            onUploaded={(name) => saveImmediate('company.signaturePath', name)}
            onRemoved={() => saveImmediate('company.signaturePath', '')}
          />
        </div>
      </div>
    </div>
  );
}
