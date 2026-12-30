import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpFileButton,
  ErpIcon,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest, uploadBinary } from '../../../core/api/httpClient';

type StudioTab = 'PRODUCTS' | 'HERO' | 'COMPANY' | 'BRAND_SOCIAL' | 'LAB' | 'RAW_JSON';
type LabSubTab = 'FLANGES' | 'FASTENERS_RTJ' | 'API598';

interface SocialsConfig {
  linkedin?: string;
  linkedinEnabled?: boolean;
  directInquiryLabel?: string;
  directInquiryEnabled?: boolean;
  youtube?: string;
  youtubeEnabled?: boolean;
  instagram?: string;
  instagramEnabled?: boolean;
  facebook?: string;
  facebookEnabled?: boolean;
  indiamart?: string;
  indiamartEnabled?: boolean;
}

interface SiteConfig {
  companyName?: string;
  isoBadge?: string;
  heroSlogan?: string;
  tagline?: string;
  footerSummary?: string;
  copyrightYear?: string;
  website?: string;
  brandLogoUrl?: string;
  faviconUrl?: string;
  phoneDisplay?: string;
  phoneRaw?: string;
  phoneSecondaryDisplay?: string;
  phoneSecondaryRaw?: string;
  email?: string;
  emailSecondary?: string;
  address?: string;
  officeAddress?: string;
  factoryAddress?: string;
  googleMapsUrl?: string;
  factoryMapsUrl?: string;
  googleMapsEmbedUrl?: string;
  socials?: SocialsConfig;
}

interface HeroSlide {
  id: string;
  tabLabel?: string;
  chipTop?: string;
  chipBottom?: string;
  badge?: string;
  title?: string;
  subtitle?: string;
  ctaPrimaryText?: string;
  ctaPrimaryLink?: string;
  ctaSecondaryText?: string;
  ctaSecondaryLink?: string;
  schematicType?: string;
  heroImage?: string;
  heroImageAlt?: string;
  divisionTheme?: string;
  active?: boolean;
  sortOrder?: number;
}

interface ShowcaseCategory {
  id: string;
  name: string;
}

interface ShowcaseProduct {
  id: number;
  slug?: string;
  name: string;
  subtitle?: string;
  category?: string;
  schematic?: string;
  image?: string;
  sizeRange?: string;
  pressureClasses?: string[];
  materials?: string[];
  endConnections?: string[];
  standardsBadge?: string;
  summary?: string;
  applications?: string;
  features?: string[];
}

interface FlangeRow {
  nps: string;
  pressureClass: string;
  od: number;
  pcd: number;
  thk: number;
  rfd: number;
  holes: number;
  holeDia: number;
  active?: boolean;
}

interface FastenerRow {
  product: string;
  sizeRange: string;
  maxLength: string;
  active?: boolean;
}

interface RtjMaterialRow {
  material: string;
  brinellMax: string;
  hrbMax: string;
  mark: string;
  active?: boolean;
}

interface Api598Row {
  cls: string;
  cwpBar: string;
  cwpPsi: string;
  shellBar: string;
  shellPsi: string;
  seatBar: string;
  seatPsi: string;
  airBar: string;
  airPsi: string;
  active?: boolean;
}

interface ShowcasePayload {
  catalogSchemaVersion?: number;
  version?: number;
  lastModified?: string;
  siteConfig?: SiteConfig;
  heroSlides?: HeroSlide[];
  categories?: ShowcaseCategory[];
  products?: ShowcaseProduct[];
  engineeringLab?: {
    flangeMatrix?: FlangeRow[];
    fasteners?: FastenerRow[];
    rtjMaterials?: RtjMaterialRow[];
    api598Tests?: Api598Row[];
  };
}

interface UploadMediaResponse {
  key?: string;
  url?: string;
  fileName?: string;
}

const STUDIO_TABS: readonly { id: StudioTab; label: string }[] = [
  { id: 'PRODUCTS', label: '1. Products & Categories' },
  { id: 'HERO', label: '2. Hero 3D Slider' },
  { id: 'COMPANY', label: '3. Company & Contacts' },
  { id: 'BRAND_SOCIAL', label: '4. Logo, Identity & Social Links' },
  { id: 'LAB', label: '5. Engineering Lab' },
  { id: 'RAW_JSON', label: 'Raw JSON' },
];

const LAB_SUB_TABS: readonly { id: LabSubTab; label: string }[] = [
  { id: 'FLANGES', label: 'ASME B16.5 Flanges' },
  { id: 'FASTENERS_RTJ', label: 'Fasteners & RTJ Hardness' },
  { id: 'API598', label: 'API 598 Test Reference' },
];

function splitList(raw: string, sep: ',' | '\n'): string[] {
  return raw
    .split(sep)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function extractMediaKey(url: string | undefined): string | null {
  if (!url) return null;
  const marker = '/api/public/showcase/media/';
  const idx = url.indexOf(marker);
  if (idx < 0) return null;
  const key = url.slice(idx + marker.length).trim();
  return key.length > 0 ? key : null;
}

export function WebsiteCatalogPanel() {
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<StudioTab>('PRODUCTS');
  const [labTab, setLabTab] = useState<LabSubTab>('FLANGES');
  const [doc, setDoc] = useState<ShowcasePayload>({});
  const [rawJson, setRawJson] = useState('');
  const [dirty, setDirty] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selectedProductIdx, setSelectedProductIdx] = useState(0);
  const [selectedSlideIdx, setSelectedSlideIdx] = useState(0);
  const [newCategoryId, setNewCategoryId] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');

  const showcaseQuery = useQuery({
    queryKey: ['admin', 'showcase'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ShowcasePayload>('/api/admin/showcase', { signal });
      return res.data ?? {};
    },
  });

  useEffect(() => {
    if (showcaseQuery.data) {
      setDoc(showcaseQuery.data);
      setRawJson(JSON.stringify(showcaseQuery.data, null, 2));
      setDirty(false);
    }
  }, [showcaseQuery.data]);

  const updateDoc = (updater: (prev: ShowcasePayload) => ShowcasePayload) => {
    setDoc((prev) => {
      const next = updater(prev);
      setRawJson(JSON.stringify(next, null, 2));
      return next;
    });
    setDirty(true);
  };

  const publishMut = useMutation({
    mutationFn: async () => {
      const payload =
        tab === 'RAW_JSON' ? (JSON.parse(rawJson) as ShowcasePayload) : { ...doc, lastModified: new Date().toISOString() };
      return apiRequest('/api/admin/showcase', { method: 'PUT', body: payload });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Showcase Published', body: 'Website catalog updated live on server.' });
      setDirty(false);
      void qc.invalidateQueries({ queryKey: ['admin', 'showcase'] });
    },
    onError: (err) =>
      pushToast({
        tone: 'danger',
        title: 'Publish Failed',
        body: err instanceof Error ? err.message : 'Invalid JSON or server error',
      }),
  });

  const uploadMediaFile = async (file: File, onUrl: (url: string) => void) => {
    setUploading(true);
    try {
      const res = await uploadBinary('/api/admin/showcase/media', file, file.name, undefined, undefined, 'POST');
      const data = (res.data ?? {}) as UploadMediaResponse;
      if (data.url) {
        onUrl(data.url);
        pushToast({ tone: 'success', title: 'Image Uploaded', body: data.fileName ?? file.name });
      }
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Image Upload Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setUploading(false);
    }
  };

  const deleteMediaUrl = async (url: string | undefined, onCleared: () => void) => {
    const key = extractMediaKey(url);
    if (!key) {
      onCleared();
      return;
    }
    try {
      await apiRequest(`/api/admin/showcase/media/${encodeURIComponent(key)}`, { method: 'DELETE' });
      onCleared();
      pushToast({ tone: 'info', title: 'Media Deleted', body: key });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Delete Media Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const site = doc.siteConfig ?? {};
  const socials = site.socials ?? {};
  const categories = doc.categories ?? [];
  const products = doc.products ?? [];
  const slides = doc.heroSlides ?? [];
  const lab = doc.engineeringLab ?? {};
  const flanges = lab.flangeMatrix ?? [];
  const fasteners = lab.fasteners ?? [];
  const rtjRows = lab.rtjMaterials ?? [];
  const api598Rows = lab.api598Tests ?? [];

  const activeProduct = products[selectedProductIdx] ?? products[0];
  const activeSlide = slides[selectedSlideIdx] ?? slides[0];

  const updateSite = (patch: Partial<SiteConfig>) =>
    updateDoc((p) => ({ ...p, siteConfig: { ...(p.siteConfig ?? {}), ...patch } }));

  const updateSocials = (patch: Partial<SocialsConfig>) =>
    updateDoc((p) => ({
      ...p,
      siteConfig: { ...(p.siteConfig ?? {}), socials: { ...(p.siteConfig?.socials ?? {}), ...patch } },
    }));

  const updateProductAt = (idx: number, patch: Partial<ShowcaseProduct>) =>
    updateDoc((p) => ({
      ...p,
      products: (p.products ?? []).map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));

  const updateSlideAt = (idx: number, patch: Partial<HeroSlide>) =>
    updateDoc((p) => ({
      ...p,
      heroSlides: (p.heroSlides ?? []).map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));

  const updateFlangeAt = (idx: number, patch: Partial<FlangeRow>) =>
    updateDoc((p) => ({
      ...p,
      engineeringLab: {
        ...(p.engineeringLab ?? {}),
        flangeMatrix: (p.engineeringLab?.flangeMatrix ?? []).map((r, i) => (i === idx ? { ...r, ...patch } : r)),
      },
    }));

  const updateFastenerAt = (idx: number, patch: Partial<FastenerRow>) =>
    updateDoc((p) => ({
      ...p,
      engineeringLab: {
        ...(p.engineeringLab ?? {}),
        fasteners: (p.engineeringLab?.fasteners ?? []).map((r, i) => (i === idx ? { ...r, ...patch } : r)),
      },
    }));

  const updateRtjAt = (idx: number, patch: Partial<RtjMaterialRow>) =>
    updateDoc((p) => ({
      ...p,
      engineeringLab: {
        ...(p.engineeringLab ?? {}),
        rtjMaterials: (p.engineeringLab?.rtjMaterials ?? []).map((r, i) => (i === idx ? { ...r, ...patch } : r)),
      },
    }));

  const updateApi598At = (idx: number, patch: Partial<Api598Row>) =>
    updateDoc((p) => ({
      ...p,
      engineeringLab: {
        ...(p.engineeringLab ?? {}),
        api598Tests: (p.engineeringLab?.api598Tests ?? []).map((r, i) => (i === idx ? { ...r, ...patch } : r)),
      },
    }));

  if (showcaseQuery.isLoading) {
    return <p className="text-sm erp-fg-neutral m-0">Loading live website showcase catalog...</p>;
  }

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2 font-bold text-sm">
              <ErpIcon name="tag" size={16} tone="pink" />
              <span>Website Catalog Studio</span>
              <StatusBadge status={`${products.length} PRODUCTS`} tone="primary" />
              <StatusBadge status={`${slides.length} SLIDES`} tone="indigo" />
              {dirty ? <StatusBadge status="UNSAVED" tone="warning" /> : <StatusBadge status="SYNCED" tone="success" />}
            </div>
            <p className="erp-field-hint m-0">
              Manage public showcase products, hero 3D slider, company contacts, branding/social links, and Engineering Lab data via /api/admin/showcase.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['admin', 'showcase'] })}>
              Reload
            </ErpButton>
            <ErpButton roleVariant="save" size="sm" icon="save" disabled={publishMut.isPending || uploading} onClick={() => publishMut.mutate()}>
              {publishMut.isPending ? 'Publishing...' : 'Publish Showcase'}
            </ErpButton>
          </div>
        </div>

        <div className="erp-tab-strip">
          {STUDIO_TABS.map((t) => (
            <ErpButton
              key={t.id}
              roleVariant={tab === t.id ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </ErpButton>
          ))}
        </div>
      </div>

      {tab === 'PRODUCTS' ? (
        <div className="space-y-4">
          <div className="erp-settings-section space-y-3">
            <div className="font-bold text-sm">Categories ({categories.length})</div>
            <div className="flex flex-wrap gap-2">
              {categories.map((cat, idx) => (
                <div key={`${cat.id}-${idx}`} className="erp-settings-subcard flex items-center gap-2 py-1.5 px-2.5 text-xs">
                  <span className="font-bold">{cat.name}</span>
                  <span className="erp-field-hint erp-mono">({cat.id})</span>
                  <ErpButton
                    roleVariant="delete"
                    size="sm"
                    icon="delete"
                    onClick={() =>
                      updateDoc((p) => ({
                        ...p,
                        categories: (p.categories ?? []).filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    Remove
                  </ErpButton>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <ErpInput placeholder="Category ID (e.g. strainers)" value={newCategoryId} onChange={(e) => setNewCategoryId(e.target.value)} />
              <ErpInput placeholder="Display Name (e.g. Strainers (2))" value={newCategoryName} onChange={(e) => setNewCategoryName(e.target.value)} />
              <ErpButton
                roleVariant="create"
                size="sm"
                icon="create"
                disabled={!newCategoryId.trim() || !newCategoryName.trim()}
                onClick={() => {
                  updateDoc((p) => ({
                    ...p,
                    categories: [...(p.categories ?? []), { id: newCategoryId.trim().toLowerCase(), name: newCategoryName.trim() }],
                  }));
                  setNewCategoryId('');
                  setNewCategoryName('');
                }}
              >
                Add Category
              </ErpButton>
            </div>
          </div>

          <div className="erp-settings-section space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm">Products ({products.length})</div>
              <ErpButton
                roleVariant="create"
                size="sm"
                icon="create"
                onClick={() => {
                  const nextId = products.reduce((m, it) => Math.max(m, it.id || 0), 0) + 1;
                  updateDoc((p) => ({
                    ...p,
                    products: [
                      ...(p.products ?? []),
                      {
                        id: nextId,
                        slug: `product-${nextId}`,
                        name: `New Product ${nextId}`,
                        category: categories[0]?.id ?? 'valves',
                        pressureClasses: [],
                        materials: [],
                        endConnections: [],
                        features: [],
                      },
                    ],
                  }));
                  setSelectedProductIdx(products.length);
                }}
              >
                Add Product
              </ErpButton>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {products.map((prod, idx) => (
                <ErpButton
                  key={String(prod.id)}
                  roleVariant={selectedProductIdx === idx ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setSelectedProductIdx(idx)}
                >
                  {prod.id}. {prod.name}
                </ErpButton>
              ))}
            </div>

            {activeProduct ? (
              <div className="erp-settings-subcard space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-sm">Editing: {activeProduct.name}</div>
                  <ErpButton
                    roleVariant="delete"
                    size="sm"
                    icon="delete"
                    onClick={() => {
                      updateDoc((p) => ({
                        ...p,
                        products: (p.products ?? []).filter((_, i) => i !== selectedProductIdx),
                      }));
                      setSelectedProductIdx(0);
                    }}
                  >
                    Delete Product
                  </ErpButton>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  <FormField label="Product Name" icon="tag" htmlFor="prod-name">
                    <ErpInput id="prod-name" value={activeProduct.name} onChange={(e) => updateProductAt(selectedProductIdx, { name: e.target.value })} />
                  </FormField>
                  <FormField label="URL Slug" icon="link" htmlFor="prod-slug">
                    <ErpInput id="prod-slug" value={activeProduct.slug ?? ''} onChange={(e) => updateProductAt(selectedProductIdx, { slug: e.target.value })} />
                  </FormField>
                  <FormField label="Category" icon="layers" htmlFor="prod-cat">
                    <ErpSelect id="prod-cat" value={activeProduct.category ?? ''} onChange={(e) => updateProductAt(selectedProductIdx, { category: e.target.value })}>
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </ErpSelect>
                  </FormField>
                  <FormField label="Size Range" icon="settings" htmlFor="prod-size">
                    <ErpInput id="prod-size" value={activeProduct.sizeRange ?? ''} onChange={(e) => updateProductAt(selectedProductIdx, { sizeRange: e.target.value })} />
                  </FormField>
                  <FormField label="Standards Badge" icon="activity" htmlFor="prod-std">
                    <ErpInput id="prod-std" value={activeProduct.standardsBadge ?? ''} onChange={(e) => updateProductAt(selectedProductIdx, { standardsBadge: e.target.value })} />
                  </FormField>
                  <FormField label="Primary Image URL" icon="import" htmlFor="prod-img">
                    <ErpInput id="prod-img" value={activeProduct.image ?? ''} onChange={(e) => updateProductAt(selectedProductIdx, { image: e.target.value })} />
                  </FormField>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ErpFileButton
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploading}
                    label="Upload Product Image"
                    onFile={(file) => void uploadMediaFile(file, (url) => updateProductAt(selectedProductIdx, { image: url }))}
                  />
                  {extractMediaKey(activeProduct.image) ? (
                    <ErpButton
                      roleVariant="delete"
                      size="sm"
                      icon="delete"
                      onClick={() => void deleteMediaUrl(activeProduct.image, () => updateProductAt(selectedProductIdx, { image: '' }))}
                    >
                      Delete Uploaded Media
                    </ErpButton>
                  ) : null}
                </div>
                <FormField label="Subtitle" icon="tag" htmlFor="prod-sub">
                  <ErpInput id="prod-sub" value={activeProduct.subtitle ?? ''} onChange={(e) => updateProductAt(selectedProductIdx, { subtitle: e.target.value })} />
                </FormField>
                <FormField label="Summary" icon="settings" htmlFor="prod-sum">
                  <ErpTextarea id="prod-sum" rows={2} value={activeProduct.summary ?? ''} onChange={(e) => updateProductAt(selectedProductIdx, { summary: e.target.value })} />
                </FormField>
                <FormField label="Applications" icon="activity" htmlFor="prod-app">
                  <ErpTextarea id="prod-app" rows={2} value={activeProduct.applications ?? ''} onChange={(e) => updateProductAt(selectedProductIdx, { applications: e.target.value })} />
                </FormField>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <FormField label="Pressure Classes (comma separated)" icon="settings" htmlFor="prod-pc">
                    <ErpInput
                      id="prod-pc"
                      value={(activeProduct.pressureClasses ?? []).join(', ')}
                      onChange={(e) => updateProductAt(selectedProductIdx, { pressureClasses: splitList(e.target.value, ',') })}
                    />
                  </FormField>
                  <FormField label="Materials (comma separated)" icon="layers" htmlFor="prod-mat">
                    <ErpInput
                      id="prod-mat"
                      value={(activeProduct.materials ?? []).join(', ')}
                      onChange={(e) => updateProductAt(selectedProductIdx, { materials: splitList(e.target.value, ',') })}
                    />
                  </FormField>
                  <FormField label="End Connections (comma separated)" icon="link" htmlFor="prod-end">
                    <ErpInput
                      id="prod-end"
                      value={(activeProduct.endConnections ?? []).join(', ')}
                      onChange={(e) => updateProductAt(selectedProductIdx, { endConnections: splitList(e.target.value, ',') })}
                    />
                  </FormField>
                </div>
                <FormField label="Features (one per line)" icon="activity" htmlFor="prod-feat">
                  <ErpTextarea
                    id="prod-feat"
                    rows={4}
                    value={(activeProduct.features ?? []).join('\n')}
                    onChange={(e) => updateProductAt(selectedProductIdx, { features: splitList(e.target.value, '\n') })}
                  />
                </FormField>
              </div>
            ) : null}
          </div>
        </div>
      ) : tab === 'HERO' ? (
        <div className="erp-settings-section space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-sm">Hero 3D Slider Slides ({slides.length})</div>
            <ErpButton
              roleVariant="create"
              size="sm"
              icon="create"
              onClick={() => {
                const next = slides.length + 1;
                updateDoc((p) => ({
                  ...p,
                  heroSlides: [
                    ...(p.heroSlides ?? []),
                    { id: `slide-${next}`, tabLabel: `0${next} Slide`, title: 'New Hero Slide', active: true, sortOrder: next },
                  ],
                }));
                setSelectedSlideIdx(slides.length);
              }}
            >
              Add Slide
            </ErpButton>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {slides.map((sl, idx) => (
              <ErpButton
                key={sl.id}
                roleVariant={selectedSlideIdx === idx ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setSelectedSlideIdx(idx)}
              >
                {sl.tabLabel || sl.id}
              </ErpButton>
            ))}
          </div>
          {activeSlide ? (
            <div className="erp-settings-subcard space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ErpToggleSwitch
                  checked={activeSlide.active !== false}
                  onChange={(v) => updateSlideAt(selectedSlideIdx, { active: v })}
                  label="Slide Active"
                  tone="success"
                />
                <ErpButton
                  roleVariant="delete"
                  size="sm"
                  icon="delete"
                  onClick={() => {
                    updateDoc((p) => ({
                      ...p,
                      heroSlides: (p.heroSlides ?? []).filter((_, i) => i !== selectedSlideIdx),
                    }));
                    setSelectedSlideIdx(0);
                  }}
                >
                  Delete Slide
                </ErpButton>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                <FormField label="Tab Label" icon="tag" htmlFor="sl-tab">
                  <ErpInput id="sl-tab" value={activeSlide.tabLabel ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { tabLabel: e.target.value })} />
                </FormField>
                <FormField label="Chip Top" icon="tag" htmlFor="sl-ct">
                  <ErpInput id="sl-ct" value={activeSlide.chipTop ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { chipTop: e.target.value })} />
                </FormField>
                <FormField label="Chip Bottom" icon="tag" htmlFor="sl-cb">
                  <ErpInput id="sl-cb" value={activeSlide.chipBottom ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { chipBottom: e.target.value })} />
                </FormField>
                <FormField label="Division Theme" icon="layers" htmlFor="sl-theme">
                  <ErpInput id="sl-theme" value={activeSlide.divisionTheme ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { divisionTheme: e.target.value })} />
                </FormField>
                <FormField label="Schematic Type" icon="settings" htmlFor="sl-sch">
                  <ErpInput id="sl-sch" value={activeSlide.schematicType ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { schematicType: e.target.value })} />
                </FormField>
                <FormField label="Sort Order" icon="settings" htmlFor="sl-ord">
                  <ErpInput
                    id="sl-ord"
                    type="number"
                    value={String(activeSlide.sortOrder ?? selectedSlideIdx + 1)}
                    onChange={(e) => updateSlideAt(selectedSlideIdx, { sortOrder: Number(e.target.value) })}
                  />
                </FormField>
              </div>
              <FormField label="Badge Text" icon="activity" htmlFor="sl-badge">
                <ErpInput id="sl-badge" value={activeSlide.badge ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { badge: e.target.value })} />
              </FormField>
              <FormField label="Headline Title" icon="tag" htmlFor="sl-title">
                <ErpInput id="sl-title" value={activeSlide.title ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { title: e.target.value })} />
              </FormField>
              <FormField label="Subtitle" icon="settings" htmlFor="sl-sub">
                <ErpTextarea id="sl-sub" rows={2} value={activeSlide.subtitle ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { subtitle: e.target.value })} />
              </FormField>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <FormField label="Primary CTA Text" icon="link" htmlFor="sl-ctap">
                  <ErpInput id="sl-ctap" value={activeSlide.ctaPrimaryText ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { ctaPrimaryText: e.target.value })} />
                </FormField>
                <FormField label="Primary CTA Link" icon="link" htmlFor="sl-ctapl">
                  <ErpInput id="sl-ctapl" value={activeSlide.ctaPrimaryLink ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { ctaPrimaryLink: e.target.value })} />
                </FormField>
                <FormField label="Secondary CTA Text" icon="link" htmlFor="sl-ctas">
                  <ErpInput id="sl-ctas" value={activeSlide.ctaSecondaryText ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { ctaSecondaryText: e.target.value })} />
                </FormField>
                <FormField label="Secondary CTA Link" icon="link" htmlFor="sl-ctasl">
                  <ErpInput id="sl-ctasl" value={activeSlide.ctaSecondaryLink ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { ctaSecondaryLink: e.target.value })} />
                </FormField>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-60">
                  <FormField label="Hero Image URL" icon="import" htmlFor="sl-img">
                    <ErpInput id="sl-img" value={activeSlide.heroImage ?? ''} onChange={(e) => updateSlideAt(selectedSlideIdx, { heroImage: e.target.value })} />
                  </FormField>
                </div>
                <ErpFileButton
                  accept="image/png,image/jpeg,image/webp"
                  disabled={uploading}
                  label="Upload Hero Image"
                  onFile={(file) => void uploadMediaFile(file, (url) => updateSlideAt(selectedSlideIdx, { heroImage: url }))}
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : tab === 'COMPANY' ? (
        <div className="erp-settings-section space-y-3">
          <div className="font-bold text-sm">Company Profile &amp; Public Contacts</div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            <FormField label="Company Name" icon="company" htmlFor="sc-name">
              <ErpInput id="sc-name" value={site.companyName ?? ''} onChange={(e) => updateSite({ companyName: e.target.value })} />
            </FormField>
            <FormField label="ISO Badge" icon="activity" htmlFor="sc-iso">
              <ErpInput id="sc-iso" value={site.isoBadge ?? ''} onChange={(e) => updateSite({ isoBadge: e.target.value })} />
            </FormField>
            <FormField label="Website Domain" icon="link" htmlFor="sc-web">
              <ErpInput id="sc-web" value={site.website ?? ''} onChange={(e) => updateSite({ website: e.target.value })} />
            </FormField>
            <FormField label="Primary Phone (Display)" icon="phone" htmlFor="sc-p1">
              <ErpInput id="sc-p1" value={site.phoneDisplay ?? ''} onChange={(e) => updateSite({ phoneDisplay: e.target.value })} />
            </FormField>
            <FormField label="Primary Phone (Raw)" icon="phone" htmlFor="sc-p1r">
              <ErpInput id="sc-p1r" value={site.phoneRaw ?? ''} onChange={(e) => updateSite({ phoneRaw: e.target.value })} />
            </FormField>
            <FormField label="Secondary Phone (Display)" icon="phone" htmlFor="sc-p2">
              <ErpInput id="sc-p2" value={site.phoneSecondaryDisplay ?? ''} onChange={(e) => updateSite({ phoneSecondaryDisplay: e.target.value })} />
            </FormField>
            <FormField label="Primary Email" icon="email" htmlFor="sc-em1">
              <ErpInput id="sc-em1" type="email" value={site.email ?? ''} onChange={(e) => updateSite({ email: e.target.value })} />
            </FormField>
            <FormField label="Secondary Email" icon="email" htmlFor="sc-em2">
              <ErpInput id="sc-em2" type="email" value={site.emailSecondary ?? ''} onChange={(e) => updateSite({ emailSecondary: e.target.value })} />
            </FormField>
            <FormField label="Copyright Year" icon="settings" htmlFor="sc-yr">
              <ErpInput id="sc-yr" value={site.copyrightYear ?? ''} onChange={(e) => updateSite({ copyrightYear: e.target.value })} />
            </FormField>
          </div>
          <FormField label="Hero Slogan" icon="tag" htmlFor="sc-slogan">
            <ErpInput id="sc-slogan" value={site.heroSlogan ?? ''} onChange={(e) => updateSite({ heroSlogan: e.target.value })} />
          </FormField>
          <FormField label="Tagline" icon="tag" htmlFor="sc-tag">
            <ErpInput id="sc-tag" value={site.tagline ?? ''} onChange={(e) => updateSite({ tagline: e.target.value })} />
          </FormField>
          <FormField label="Footer Summary" icon="settings" htmlFor="sc-foot">
            <ErpTextarea id="sc-foot" rows={2} value={site.footerSummary ?? ''} onChange={(e) => updateSite({ footerSummary: e.target.value })} />
          </FormField>
          <FormField label="Office Address" icon="company" htmlFor="sc-off">
            <ErpTextarea id="sc-off" rows={2} value={site.officeAddress ?? site.address ?? ''} onChange={(e) => updateSite({ officeAddress: e.target.value, address: e.target.value })} />
          </FormField>
          <FormField label="Factory Address" icon="warehouse" htmlFor="sc-fac">
            <ErpTextarea id="sc-fac" rows={2} value={site.factoryAddress ?? ''} onChange={(e) => updateSite({ factoryAddress: e.target.value })} />
          </FormField>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <FormField label="Office Google Maps URL" icon="link" htmlFor="sc-m1">
              <ErpInput id="sc-m1" value={site.googleMapsUrl ?? ''} onChange={(e) => updateSite({ googleMapsUrl: e.target.value })} />
            </FormField>
            <FormField label="Factory Google Maps URL" icon="link" htmlFor="sc-m2">
              <ErpInput id="sc-m2" value={site.factoryMapsUrl ?? ''} onChange={(e) => updateSite({ factoryMapsUrl: e.target.value })} />
            </FormField>
            <FormField label="Google Maps Embed URL" icon="link" htmlFor="sc-m3">
              <ErpInput id="sc-m3" value={site.googleMapsEmbedUrl ?? ''} onChange={(e) => updateSite({ googleMapsEmbedUrl: e.target.value })} />
            </FormField>
          </div>
        </div>
      ) : tab === 'BRAND_SOCIAL' ? (
        <div className="space-y-4">
          <div className="erp-settings-section space-y-3">
            <div className="font-bold text-sm">Brand Logo &amp; Favicon</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="erp-settings-subcard space-y-2">
                <FormField label="Brand Logo URL" icon="import" htmlFor="br-logo">
                  <ErpInput id="br-logo" value={site.brandLogoUrl ?? ''} onChange={(e) => updateSite({ brandLogoUrl: e.target.value })} />
                </FormField>
                <ErpFileButton
                  accept="image/png,image/jpeg,image/webp"
                  disabled={uploading}
                  label="Upload Brand Logo"
                  onFile={(file) => void uploadMediaFile(file, (url) => updateSite({ brandLogoUrl: url }))}
                />
              </div>
              <div className="erp-settings-subcard space-y-2">
                <FormField label="Favicon URL" icon="import" htmlFor="br-fav">
                  <ErpInput id="br-fav" value={site.faviconUrl ?? ''} onChange={(e) => updateSite({ faviconUrl: e.target.value })} />
                </FormField>
                <ErpFileButton
                  accept="image/png,image/jpeg,image/webp"
                  disabled={uploading}
                  label="Upload Favicon"
                  onFile={(file) => void uploadMediaFile(file, (url) => updateSite({ faviconUrl: url }))}
                />
              </div>
            </div>
          </div>

          <div className="erp-settings-section space-y-3">
            <div className="font-bold text-sm">Social &amp; Inquiry Channels</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(
                [
                  { label: 'LinkedIn', urlKey: 'linkedin', onKey: 'linkedinEnabled' },
                  { label: 'YouTube', urlKey: 'youtube', onKey: 'youtubeEnabled' },
                  { label: 'Instagram', urlKey: 'instagram', onKey: 'instagramEnabled' },
                  { label: 'Facebook', urlKey: 'facebook', onKey: 'facebookEnabled' },
                  { label: 'IndiaMART', urlKey: 'indiamart', onKey: 'indiamartEnabled' },
                ] as const
              ).map((ch) => (
                <div key={ch.urlKey} className="erp-settings-subcard space-y-2">
                  <ErpToggleSwitch
                    checked={Boolean(socials[ch.onKey])}
                    onChange={(v) => updateSocials({ [ch.onKey]: v })}
                    label={`${ch.label} Enabled`}
                    tone="info"
                  />
                  <ErpInput
                    placeholder={`${ch.label} URL`}
                    value={socials[ch.urlKey] ?? ''}
                    onChange={(e) => updateSocials({ [ch.urlKey]: e.target.value })}
                  />
                </div>
              ))}
              <div className="erp-settings-subcard space-y-2">
                <ErpToggleSwitch
                  checked={Boolean(socials.directInquiryEnabled)}
                  onChange={(v) => updateSocials({ directInquiryEnabled: v })}
                  label="Direct Inquiry (WhatsApp) Enabled"
                  tone="success"
                />
                <ErpInput
                  placeholder="Direct Inquiry Button Label"
                  value={socials.directInquiryLabel ?? ''}
                  onChange={(e) => updateSocials({ directInquiryLabel: e.target.value })}
                />
              </div>
            </div>
          </div>
        </div>
      ) : tab === 'LAB' ? (
        <div className="erp-settings-section space-y-3">
          <div className="erp-tab-strip">
            {LAB_SUB_TABS.map((st) => (
              <ErpButton key={st.id} roleVariant={labTab === st.id ? 'primary' : 'ghost'} size="sm" onClick={() => setLabTab(st.id)}>
                {st.label}
              </ErpButton>
            ))}
          </div>

          {labTab === 'FLANGES' ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-sm">ASME B16.5 Flange Matrix ({flanges.length} rows)</div>
                <ErpButton
                  roleVariant="create"
                  size="sm"
                  icon="create"
                  onClick={() =>
                    updateDoc((p) => ({
                      ...p,
                      engineeringLab: {
                        ...(p.engineeringLab ?? {}),
                        flangeMatrix: [
                          ...(p.engineeringLab?.flangeMatrix ?? []),
                          { nps: '1"', pressureClass: '150#', od: 110, pcd: 79.4, thk: 12.7, rfd: 50.8, holes: 4, holeDia: 15.9, active: true },
                        ],
                      },
                    }))
                  }
                >
                  Add Flange Row
                </ErpButton>
              </div>
              <div className="space-y-2">
                {flanges.map((row, idx) => (
                  <div key={`${row.nps}-${row.pressureClass}-${idx}`} className="erp-settings-subcard grid grid-cols-2 md:grid-cols-5 lg:grid-cols-10 gap-2 items-center">
                    <ErpInput value={row.nps} onChange={(e) => updateFlangeAt(idx, { nps: e.target.value })} />
                    <ErpInput value={row.pressureClass} onChange={(e) => updateFlangeAt(idx, { pressureClass: e.target.value })} />
                    <ErpInput type="number" value={String(row.od)} onChange={(e) => updateFlangeAt(idx, { od: Number(e.target.value) })} />
                    <ErpInput type="number" value={String(row.pcd)} onChange={(e) => updateFlangeAt(idx, { pcd: Number(e.target.value) })} />
                    <ErpInput type="number" value={String(row.thk)} onChange={(e) => updateFlangeAt(idx, { thk: Number(e.target.value) })} />
                    <ErpInput type="number" value={String(row.rfd)} onChange={(e) => updateFlangeAt(idx, { rfd: Number(e.target.value) })} />
                    <ErpInput type="number" value={String(row.holes)} onChange={(e) => updateFlangeAt(idx, { holes: Number(e.target.value) })} />
                    <ErpInput type="number" value={String(row.holeDia)} onChange={(e) => updateFlangeAt(idx, { holeDia: Number(e.target.value) })} />
                    <ErpToggleSwitch checked={row.active !== false} onChange={(v) => updateFlangeAt(idx, { active: v })} label="On" tone="success" />
                    <ErpButton
                      roleVariant="delete"
                      size="sm"
                      icon="delete"
                      onClick={() =>
                        updateDoc((p) => ({
                          ...p,
                          engineeringLab: {
                            ...(p.engineeringLab ?? {}),
                            flangeMatrix: (p.engineeringLab?.flangeMatrix ?? []).filter((_, i) => i !== idx),
                          },
                        }))
                      }
                    >
                      Del
                    </ErpButton>
                  </div>
                ))}
              </div>
            </div>
          ) : labTab === 'FASTENERS_RTJ' ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-sm">Fasteners ({fasteners.length})</div>
                  <ErpButton
                    roleVariant="create"
                    size="sm"
                    icon="create"
                    onClick={() =>
                      updateDoc((p) => ({
                        ...p,
                        engineeringLab: {
                          ...(p.engineeringLab ?? {}),
                          fasteners: [...(p.engineeringLab?.fasteners ?? []), { product: 'New Fastener', sizeRange: 'M6–M64', maxLength: '1000 MM', active: true }],
                        },
                      }))
                    }
                  >
                    Add Fastener
                  </ErpButton>
                </div>
                {fasteners.map((row, idx) => (
                  <div key={`${row.product}-${idx}`} className="erp-settings-subcard grid grid-cols-1 md:grid-cols-5 gap-2 items-center">
                    <ErpInput value={row.product} onChange={(e) => updateFastenerAt(idx, { product: e.target.value })} />
                    <ErpInput value={row.sizeRange} onChange={(e) => updateFastenerAt(idx, { sizeRange: e.target.value })} />
                    <ErpInput value={row.maxLength} onChange={(e) => updateFastenerAt(idx, { maxLength: e.target.value })} />
                    <ErpToggleSwitch checked={row.active !== false} onChange={(v) => updateFastenerAt(idx, { active: v })} label="Active" tone="success" />
                    <ErpButton
                      roleVariant="delete"
                      size="sm"
                      icon="delete"
                      onClick={() =>
                        updateDoc((p) => ({
                          ...p,
                          engineeringLab: {
                            ...(p.engineeringLab ?? {}),
                            fasteners: (p.engineeringLab?.fasteners ?? []).filter((_, i) => i !== idx),
                          },
                        }))
                      }
                    >
                      Remove
                    </ErpButton>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-sm">RTJ Gasket Hardness ({rtjRows.length})</div>
                  <ErpButton
                    roleVariant="create"
                    size="sm"
                    icon="create"
                    onClick={() =>
                      updateDoc((p) => ({
                        ...p,
                        engineeringLab: {
                          ...(p.engineeringLab ?? {}),
                          rtjMaterials: [...(p.engineeringLab?.rtjMaterials ?? []), { material: 'SS 304', brinellMax: '160', hrbMax: '83', mark: 'S304', active: true }],
                        },
                      }))
                    }
                  >
                    Add RTJ Material
                  </ErpButton>
                </div>
                {rtjRows.map((row, idx) => (
                  <div key={`${row.material}-${idx}`} className="erp-settings-subcard grid grid-cols-2 md:grid-cols-6 gap-2 items-center">
                    <ErpInput value={row.material} onChange={(e) => updateRtjAt(idx, { material: e.target.value })} />
                    <ErpInput value={row.brinellMax} onChange={(e) => updateRtjAt(idx, { brinellMax: e.target.value })} />
                    <ErpInput value={row.hrbMax} onChange={(e) => updateRtjAt(idx, { hrbMax: e.target.value })} />
                    <ErpInput value={row.mark} onChange={(e) => updateRtjAt(idx, { mark: e.target.value })} />
                    <ErpToggleSwitch checked={row.active !== false} onChange={(v) => updateRtjAt(idx, { active: v })} label="Active" tone="success" />
                    <ErpButton
                      roleVariant="delete"
                      size="sm"
                      icon="delete"
                      onClick={() =>
                        updateDoc((p) => ({
                          ...p,
                          engineeringLab: {
                            ...(p.engineeringLab ?? {}),
                            rtjMaterials: (p.engineeringLab?.rtjMaterials ?? []).filter((_, i) => i !== idx),
                          },
                        }))
                      }
                    >
                      Remove
                    </ErpButton>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-sm">API 598 Test Reference ({api598Rows.length})</div>
                <ErpButton
                  roleVariant="create"
                  size="sm"
                  icon="create"
                  onClick={() =>
                    updateDoc((p) => ({
                      ...p,
                      engineeringLab: {
                        ...(p.engineeringLab ?? {}),
                        api598Tests: [
                          ...(p.engineeringLab?.api598Tests ?? []),
                          { cls: 'Class 150#', cwpBar: '19.6', cwpPsi: '285', shellBar: '30.0', shellPsi: '450', seatBar: '22.0', seatPsi: '315', airBar: '6.0', airPsi: '80–100', active: true },
                        ],
                      },
                    }))
                  }
                >
                  Add Test Class
                </ErpButton>
              </div>
              {api598Rows.map((row, idx) => (
                <div key={`${row.cls}-${idx}`} className="erp-settings-subcard grid grid-cols-2 md:grid-cols-6 lg:grid-cols-11 gap-2 items-center">
                  <ErpInput value={row.cls} onChange={(e) => updateApi598At(idx, { cls: e.target.value })} />
                  <ErpInput value={row.cwpBar} onChange={(e) => updateApi598At(idx, { cwpBar: e.target.value })} />
                  <ErpInput value={row.cwpPsi} onChange={(e) => updateApi598At(idx, { cwpPsi: e.target.value })} />
                  <ErpInput value={row.shellBar} onChange={(e) => updateApi598At(idx, { shellBar: e.target.value })} />
                  <ErpInput value={row.shellPsi} onChange={(e) => updateApi598At(idx, { shellPsi: e.target.value })} />
                  <ErpInput value={row.seatBar} onChange={(e) => updateApi598At(idx, { seatBar: e.target.value })} />
                  <ErpInput value={row.seatPsi} onChange={(e) => updateApi598At(idx, { seatPsi: e.target.value })} />
                  <ErpInput value={row.airBar} onChange={(e) => updateApi598At(idx, { airBar: e.target.value })} />
                  <ErpInput value={row.airPsi} onChange={(e) => updateApi598At(idx, { airPsi: e.target.value })} />
                  <ErpToggleSwitch checked={row.active !== false} onChange={(v) => updateApi598At(idx, { active: v })} label="On" tone="success" />
                  <ErpButton
                    roleVariant="delete"
                    size="sm"
                    icon="delete"
                    onClick={() =>
                      updateDoc((p) => ({
                        ...p,
                        engineeringLab: {
                          ...(p.engineeringLab ?? {}),
                          api598Tests: (p.engineeringLab?.api598Tests ?? []).filter((_, i) => i !== idx),
                        },
                      }))
                    }
                  >
                    Del
                  </ErpButton>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="erp-settings-section space-y-2">
          <div className="font-bold text-sm">Raw Showcase JSON Payload</div>
          <div className="erp-field-hint">Direct JSON view synced with the structured editors above. Publishing validates JSON syntax before calling PUT /api/admin/showcase.</div>
          <ErpTextarea
            className="erp-mono min-h-96"
            value={rawJson}
            onChange={(e) => {
              setRawJson(e.target.value);
              setDirty(true);
            }}
          />
        </div>
      )}
    </div>
  );
}
