import {
  ErpDatePicker,
  ErpIcon,
  ErpInput,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
} from '../../../components/erp/ErpControls';
import { useLookupValues } from '../../../core/lookups/useLookups';
import { AssetCard } from './AssetCard';
import { getVal, isBool, type SettingsPanelProps } from './types';

const FALLBACK_BUSINESS_TYPES = [
  'Proprietorship',
  'Partnership',
  'Private Limited Company',
  'Public Limited Company',
  'Limited Liability Partnership',
  'Trust',
  'Society',
  'Other',
];

const FALLBACK_INDUSTRIES = [
  'Manufacturing',
  'Trading',
  'Retail',
  'Wholesale',
  'Construction',
  'Engineering',
  'Textile',
  'Automotive',
  'Information Technology',
  'Professional Services',
  'Logistics',
  'Healthcare',
  'Food & Beverage',
  'Other',
];

const BG_SCOPES = [
  { value: 'ALL_PANELS', label: 'All Screens (Startup, Auth & Workspace)' },
  { value: 'AUTH_ONLY', label: 'Pre-Login Screens Only (Splash, Login, Registration, Email)' },
];

const BG_INTENSITIES = [
  { value: '0.15', label: 'Subtle (15%)' },
  { value: '0.25', label: 'Soft (25%)' },
  { value: '0.40', label: 'Balanced (40%)' },
  { value: '0.55', label: 'Vivid (55%)' },
];

export function CompanyPanel({ values, draft, setField, saveImmediate }: SettingsPanelProps) {
  const businessTypesQuery = useLookupValues('BUSINESS_TYPE');
  const industriesQuery = useLookupValues('INDUSTRY');
  const businessTypes =
    businessTypesQuery.data && businessTypesQuery.data.length > 0
      ? businessTypesQuery.data
      : FALLBACK_BUSINESS_TYPES;
  const industries =
    industriesQuery.data && industriesQuery.data.length > 0
      ? industriesQuery.data
      : FALLBACK_INDUSTRIES;
  const companyName = getVal(values, draft, 'company.name');
  const bgEnabled = isBool(getVal(values, draft, 'application.backgroundEnabled', 'true'), true);

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 font-bold text-sm">
            <ErpIcon name="company" size={16} tone="primary" />
            <span>Company &amp; Billing</span>
          </div>
          <p className="erp-field-hint m-0">Business identity, primary contact details, statutory IDs, and application branding.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          <FormField label="Company Name" icon="company" htmlFor="cmp-name" required>
            <ErpInput id="cmp-name" value={companyName} placeholder="Enter company name" onChange={(e) => { setField('company.name', e.target.value); setField('application.displayName', e.target.value); }} />
          </FormField>
          <FormField label="Phone" icon="phone" htmlFor="cmp-phone">
            <ErpInput id="cmp-phone" value={getVal(values, draft, 'company.phone')} placeholder="Enter phone number" onChange={(e) => setField('company.phone', e.target.value)} />
          </FormField>
          <FormField label="Company Email" icon="email" htmlFor="cmp-email">
            <ErpInput id="cmp-email" type="email" value={getVal(values, draft, 'company.email')} placeholder="company@example.com" onChange={(e) => setField('company.email', e.target.value)} />
          </FormField>
          <FormField label="GSTIN" icon="tax" htmlFor="cmp-gstin">
            <ErpInput id="cmp-gstin" value={getVal(values, draft, 'company.gstin')} placeholder="15-digit GSTIN" onChange={(e) => setField('company.gstin', e.target.value.toUpperCase())} />
          </FormField>

          <FormField label="PAN" icon="key" htmlFor="cmp-pan">
            <ErpInput id="cmp-pan" value={getVal(values, draft, 'company.pan')} placeholder="10-digit PAN" onChange={(e) => setField('company.pan', e.target.value.toUpperCase())} />
          </FormField>
          <FormField label="Business Type" icon="tag" htmlFor="cmp-btype">
            <ErpSelect id="cmp-btype" value={getVal(values, draft, 'company.businessType', 'Proprietorship')} onChange={(e) => setField('company.businessType', e.target.value)}>
              {businessTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Industry" icon="layers" htmlFor="cmp-ind">
            <ErpSelect id="cmp-ind" value={getVal(values, draft, 'company.industry', 'Manufacturing')} onChange={(e) => setField('company.industry', e.target.value)}>
              {industries.map((i) => <option key={i} value={i}>{i}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Financial Year Start" icon="calendar" htmlFor="cmp-fy">
            <ErpDatePicker id="cmp-fy" value={getVal(values, draft, 'company.financialYearStart', '')} onChange={(v) => setField('company.financialYearStart', v)} />
          </FormField>

          <FormField label="Application Display Name" icon="dashboard" htmlFor="cmp-appname" hint="Inherited automatically from Company Name above">
            <ErpInput id="cmp-appname" value={companyName || 'DSE ERP'} disabled placeholder="Uses Company Name" />
          </FormField>
          <FormField label="Application Tagline" icon="tag" htmlFor="cmp-apptag">
            <ErpInput id="cmp-apptag" value={getVal(values, draft, 'application.tagline', 'Business Management Suite')} placeholder="Business Management Suite" onChange={(e) => setField('application.tagline', e.target.value)} />
          </FormField>
          <div className="md:col-span-2">
            <FormField label="Startup Message" icon="activity" htmlFor="cmp-startmsg">
              <ErpInput id="cmp-startmsg" value={getVal(values, draft, 'application.startingText')} placeholder="Starting your company..." onChange={(e) => setField('application.startingText', e.target.value)} />
            </FormField>
          </div>
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex items-center gap-2 font-bold text-sm">
          <ErpIcon name="layers" size={16} tone="purple" />
          <span>Application Branding</span>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <div className="lg:col-span-2">
            <AssetCard
              title="Application Banner"
              purpose="Wide application artwork • Recommended 1600 × 320"
              resourceKey="application.brandImagePath"
              configuredPath={values['application.brandImagePath']}
              emptyText="No application banner selected"
              onUploaded={(name) => saveImmediate('application.brandImagePath', name)}
              onRemoved={() => saveImmediate('application.brandImagePath', '')}
            />
          </div>
          <AssetCard
            title="Application Mark / Splash Logo"
            purpose="Small square mark shown below the banner • Recommended 512 × 512"
            resourceKey="application.markImagePath"
            configuredPath={values['application.markImagePath']}
            emptyText="No application mark selected"
            onUploaded={(name) => saveImmediate('application.markImagePath', name)}
            onRemoved={() => saveImmediate('application.markImagePath', '')}
          />
        </div>

        <div className="erp-settings-subcard space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-xs">Screen Panel Background Image</div>
              <div className="erp-field-hint">Subtle widescreen background shown behind whitespace areas • Recommended 1920 × 1080</div>
            </div>
            <ErpToggleSwitch
              checked={bgEnabled}
              onChange={(next) => setField('application.backgroundEnabled', String(next))}
              label="Enable Screen Background"
              tone="primary"
            />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <AssetCard
              title="Panel Background Artwork"
              purpose="Applied with automatic Light/Dark readability tint"
              resourceKey="application.backgroundImagePath"
              configuredPath={values['application.backgroundImagePath']}
              emptyText="No background image selected"
              onUploaded={(name) => saveImmediate('application.backgroundImagePath', name)}
              onRemoved={() => saveImmediate('application.backgroundImagePath', '')}
            />
            <div className="space-y-3">
              <FormField label="Apply Background To" icon="dashboard" htmlFor="bg-scope">
                <ErpSelect id="bg-scope" value={getVal(values, draft, 'application.backgroundScope', 'ALL_PANELS')} onChange={(e) => setField('application.backgroundScope', e.target.value)}>
                  {BG_SCOPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </ErpSelect>
              </FormField>
              <FormField label="Background Visibility" icon="view" htmlFor="bg-opacity">
                <ErpSelect id="bg-opacity" value={getVal(values, draft, 'application.backgroundOpacity', '0.25')} onChange={(e) => setField('application.backgroundOpacity', e.target.value)}>
                  {BG_INTENSITIES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </ErpSelect>
              </FormField>
              <div className="erp-settings-impact">
                A Light/Dark readability tint automatically preserves card contrast and text legibility.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
