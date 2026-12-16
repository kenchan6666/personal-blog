"use client";

import { useEffect, useRef, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import {
  emptyLocalized,
  emptyOwnerSite,
  fetchOwnerSite,
  getSessionToken,
  localizedText,
  mediaUrl,
  saveOwnerSite,
  uploadOwnerAvatar,
  uploadOwnerHeroVisual,
  clearOwnerHeroVisual,
  type OwnerLink,
  type OwnerNowItem,
  type OwnerSite,
} from "@/lib/api";
import { CONTACT_PRESETS, type ContactPreset } from "@/lib/contact-link";
import { pruneEmptyNowItems, removeNowItemAt } from "@/lib/now-items";
import { BilingualField } from "./bilingual-field";
import { CmsCard } from "./cms-card";
import { CmsModal } from "./cms-modal";
import { HeroVisualEditor } from "./hero-visual-editor";

type Props = {
  dict: Dictionary;
};

type NowDraftEntry = {
  uid: number;
  item: OwnerNowItem;
};

export function SiteEditor({ dict }: Props) {
  const a = dict.admin;
  const [site, setSite] = useState<OwnerSite>(emptyOwnerSite());
  const [open, setOpen] = useState(false);
  const [nowOpen, setNowOpen] = useState(false);
  const [nowDrafts, setNowDrafts] = useState<NowDraftEntry[]>([]);
  const [nowDirty, setNowDirty] = useState(false);
  const [freshNowUid, setFreshNowUid] = useState<number | null>(null);
  const [removingNowIndex, setRemovingNowIndex] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingHero, setUploadingHero] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nextUid = useRef(1);
  const nowCardRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const freshTimer = useRef<number | null>(null);

  useEffect(() => {
    const token = getSessionToken();
    if (!token) return;
    fetchOwnerSite(token)
      .then((data) => setSite({ ...emptyOwnerSite(), ...data }))
      .catch(() => setError(a.errorGeneric))
      .finally(() => setLoading(false));
  }, [a.errorGeneric]);

  function makeNowDraft(item?: OwnerNowItem): NowDraftEntry {
    const uid = nextUid.current++;
    return {
      uid,
      item: item ?? {
        label: emptyLocalized(),
        text: emptyLocalized(),
        note: emptyLocalized(),
        order: 0,
      },
    };
  }

  function highlightAndScrollNow(uid: number) {
    setFreshNowUid(uid);
    if (freshTimer.current !== null) {
      window.clearTimeout(freshTimer.current);
    }
    freshTimer.current = window.setTimeout(() => {
      setFreshNowUid(null);
      freshTimer.current = null;
    }, 1500);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const el = nowCardRefs.current.get(uid);
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        const input = el.querySelector<HTMLInputElement>("input");
        input?.focus();
      });
    });
  }

  function openNowModal(appendNew = false) {
    setMessage(null);
    setError(null);
    const existing = (site.nowItems ?? []).map((item) => makeNowDraft(item));
    if (appendNew || existing.length === 0) {
      const added = makeNowDraft({
        label: emptyLocalized(),
        text: emptyLocalized(),
        note: emptyLocalized(),
        order: existing.length,
      });
      setNowDrafts([...existing, added]);
      setNowDirty(appendNew);
      setNowOpen(true);
      highlightAndScrollNow(added.uid);
      return;
    }
    setNowDrafts(existing);
    setNowDirty(false);
    setNowOpen(true);
  }

  function updateLink(index: number, patch: Partial<OwnerLink>) {
    setSite((prev) => ({
      ...prev,
      links: prev.links.map((link, i) =>
        i === index ? { ...link, ...patch } : link,
      ),
    }));
  }

  function addLink(preset?: ContactPreset) {
    setSite((prev) => ({
      ...prev,
      links: [
        ...prev.links,
        {
          label: preset
            ? {
                "zh-Hant": preset.labelZh,
                "zh-Hans": preset.labelHans,
                en: preset.labelEn,
              }
            : emptyLocalized(),
          url: "",
          order: prev.links.length,
        },
      ],
    }));
  }

  function removeLink(index: number) {
    setSite((prev) => ({
      ...prev,
      links: prev.links.filter((_, i) => i !== index),
    }));
  }

  function updateNowDraft(uid: number, patch: Partial<OwnerNowItem>) {
    setNowDrafts((prev) =>
      prev.map((entry) =>
        entry.uid === uid
          ? { ...entry, item: { ...entry.item, ...patch } }
          : entry,
      ),
    );
    setNowDirty(true);
    setMessage(null);
  }

  function addNowDraft() {
    const added = makeNowDraft({
      label: emptyLocalized(),
      text: emptyLocalized(),
      note: emptyLocalized(),
      order: nowDrafts.length,
    });
    setNowDrafts((prev) => [...prev, added]);
    setNowDirty(true);
    setError(null);
    setMessage(a.nowAdded);
    highlightAndScrollNow(added.uid);
  }

  function removeNowDraft(uid: number) {
    setNowDrafts((prev) => prev.filter((entry) => entry.uid !== uid));
    setNowDirty(true);
    setMessage(null);
  }

  async function removeSavedNowItem(originalIndex: number) {
    const token = getSessionToken();
    if (!token || removingNowIndex !== null) return;
    setRemovingNowIndex(originalIndex);
    setMessage(null);
    setError(null);
    const nextNowItems = removeNowItemAt(site.nowItems ?? [], originalIndex);
    try {
      const saved = await saveOwnerSite(token, {
        ...site,
        nowItems: nextNowItems,
      });
      setSite(saved);
      setMessage(a.deleted);
    } catch {
      setError(a.errorGeneric);
    } finally {
      setRemovingNowIndex(null);
    }
  }

  async function onAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const token = getSessionToken();
    if (!token) return;
    setUploading(true);
    setMessage(null);
    setError(null);
    try {
      const result = await uploadOwnerAvatar(token, file);
      setSite((prev) => ({ ...prev, avatarUrl: result.avatarUrl }));
      setMessage(a.avatarUploaded);
    } catch {
      setError(a.errorGeneric);
    } finally {
      setUploading(false);
    }
  }

  async function onHeroVisualChange(file: File) {
    const token = getSessionToken();
    if (!token) return;
    setUploadingHero(true);
    setMessage(null);
    setError(null);
    try {
      const saved = await uploadOwnerHeroVisual(token, file);
      setSite((prev) => ({
        ...prev,
        ...saved,
        heroVisualPosX: prev.heroVisualPosX,
        heroVisualPosY: prev.heroVisualPosY,
        heroVisualScale: prev.heroVisualScale,
        heroVisualBlur: prev.heroVisualBlur,
      }));
      setMessage(a.heroVisualUploaded);
    } catch {
      setError(a.errorGeneric);
    } finally {
      setUploadingHero(false);
    }
  }

  async function onHeroVisualClear() {
    const token = getSessionToken();
    if (!token) return;
    setUploadingHero(true);
    setMessage(null);
    setError(null);
    try {
      const saved = await clearOwnerHeroVisual(token);
      setSite(saved);
      setMessage(a.heroVisualCleared);
    } catch {
      setError(a.errorGeneric);
    } finally {
      setUploadingHero(false);
    }
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    const token = getSessionToken();
    if (!token) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const saved = await saveOwnerSite(token, site);
      setSite(saved);
      setMessage(a.saved);
    } catch {
      setError(a.errorGeneric);
    } finally {
      setSaving(false);
    }
  }

  async function onSaveNow(e: React.FormEvent) {
    e.preventDefault();
    const token = getSessionToken();
    if (!token) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    const cleaned = pruneEmptyNowItems(nowDrafts.map((entry) => entry.item));
    try {
      const saved = await saveOwnerSite(token, { ...site, nowItems: cleaned });
      setSite(saved);
      setNowDrafts((saved.nowItems ?? []).map((item) => makeNowDraft(item)));
      setNowDirty(false);
      setMessage(a.saved);
    } catch {
      setError(a.errorGeneric);
    } finally {
      setSaving(false);
    }
  }

  const brand = localizedText(site.brand);
  const previewProps = {
    editLabel: a.editTab,
    previewLabel: a.preview,
    translateLabel: a.translate,
    translatingLabel: a.translating,
    emptyPreview: a.emptyPreview,
    onTranslateError: (code: string) =>
      setError(code === "empty_source" ? a.errorTranslateEmpty : a.errorTranslate),
  };

  return (
    <div className="grid gap-5">
    <CmsCard
      title={a.siteEditor}
      action={
        <button
          type="button"
          className="btn-ghost text-sm"
          onClick={() => {
            setMessage(null);
            setError(null);
            setOpen(true);
          }}
        >
          {a.editSite}
        </button>
      }
    >
      {loading ? (
        <p className="text-sm text-[var(--text-muted)]">{a.loadingSite}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          {site.avatarUrl ? (
            <img
              src={mediaUrl(site.avatarUrl)}
              alt=""
              width={64}
              height={64}
              className="avatar-frame h-16 w-16 object-cover"
            />
          ) : (
            <div className="avatar-frame flex h-16 w-16 items-center justify-center text-xs text-[var(--text-muted)]">
              {a.noAvatar}
            </div>
          )}
          <div>
            <p className="display-font text-lg font-bold">
              {brand || a.fieldBrand}
            </p>
            <p className="text-sm text-[var(--text-muted)]">
              {site.publicEmail || a.fieldPublicEmail}
            </p>
          </div>
        </div>
      )}
      {error && !open ? (
        <p className="mt-3 text-sm text-[var(--danger)]">{error}</p>
      ) : null}

      <CmsModal
        open={open}
        title={a.siteEditor}
        closeLabel={a.close}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button
              type="submit"
              form="site-form"
              className="btn-cta"
              disabled={saving}
            >
              {saving ? a.saving : a.save}
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setOpen(false)}
            >
              {a.close}
            </button>
            {message ? (
              <p className="text-sm text-[var(--text-muted)]">{message}</p>
            ) : null}
            {error ? (
              <p className="text-sm text-[var(--danger)]">{error}</p>
            ) : null}
          </>
        }
      >
        <form id="site-form" onSubmit={onSave}>
          <div className="mb-8">
            <p className="mb-3 text-sm font-semibold">{a.fieldAvatar}</p>
            <div className="flex flex-wrap items-center gap-5">
              {site.avatarUrl ? (
                <img
                  src={mediaUrl(site.avatarUrl)}
                  alt=""
                  width={96}
                  height={96}
                  className="avatar-frame h-24 w-24 object-cover"
                />
              ) : (
                <div className="avatar-frame flex h-24 w-24 items-center justify-center text-xs text-[var(--text-muted)]">
                  {a.noAvatar}
                </div>
              )}
              <label className="btn-ghost cursor-pointer text-sm">
                {uploading ? a.uploadingAvatar : a.uploadAvatar}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={onAvatarChange}
                  disabled={uploading}
                />
              </label>
            </div>
          </div>

          <HeroVisualEditor
            site={site}
            uploading={uploadingHero}
            onUpload={onHeroVisualChange}
            onClear={onHeroVisualClear}
            onChange={(patch) => setSite((prev) => ({ ...prev, ...patch }))}
            labels={{
              fieldHeroVisual: a.fieldHeroVisual,
              uploadHeroVisual: a.uploadHeroVisual,
              uploadingHeroVisual: a.uploadingHeroVisual,
              clearHeroVisual: a.clearHeroVisual,
              heroVisualHint: a.heroVisualHint,
              heroVisualPosX: a.heroVisualPosX,
              heroVisualPosY: a.heroVisualPosY,
              heroVisualScale: a.heroVisualScale,
              heroVisualBlur: a.heroVisualBlur,
              noHeroVisual: a.noHeroVisual,
            }}
          />

          <BilingualField
            label={a.fieldBrand}
            value={site.brand}
            onChange={(brand) => setSite({ ...site, brand })}
            {...previewProps}
          />
          <BilingualField
            label={a.fieldHeroHeadline}
            value={site.heroHeadline}
            onChange={(heroHeadline) => setSite({ ...site, heroHeadline })}
            {...previewProps}
          />
          <BilingualField
            label={a.fieldHeroSupport}
            value={site.heroSupport}
            onChange={(heroSupport) => setSite({ ...site, heroSupport })}
            multiline
            previewable
            rows={4}
            {...previewProps}
          />
          <BilingualField
            label={a.fieldCtaProjects}
            value={site.heroCtaProjects}
            onChange={(heroCtaProjects) =>
              setSite({ ...site, heroCtaProjects })
            }
            {...previewProps}
          />
          <BilingualField
            label={a.fieldCtaArticles}
            value={site.heroCtaArticles}
            onChange={(heroCtaArticles) =>
              setSite({ ...site, heroCtaArticles })
            }
            {...previewProps}
          />
          <BilingualField
            label={a.fieldArticlesLead}
            value={site.articlesLead}
            onChange={(articlesLead) => setSite({ ...site, articlesLead })}
            multiline
            rows={3}
            {...previewProps}
          />
          <BilingualField
            label={a.fieldAboutLead}
            value={site.aboutLead}
            onChange={(aboutLead) => setSite({ ...site, aboutLead })}
            multiline
            rows={3}
            {...previewProps}
          />
          <BilingualField
            label={a.fieldAboutEmpty}
            value={site.aboutEmpty}
            onChange={(aboutEmpty) => setSite({ ...site, aboutEmpty })}
            multiline
            rows={2}
            {...previewProps}
          />
          <BilingualField
            label={a.fieldBio}
            value={site.bio}
            onChange={(bio) => setSite({ ...site, bio })}
            multiline
            previewable
            rows={5}
            {...previewProps}
          />
          <BilingualField
            label={a.fieldSkills}
            value={site.skills}
            onChange={(skills) => setSite({ ...site, skills })}
            multiline
            previewable
            rows={4}
            {...previewProps}
          />
          <BilingualField
            label={a.fieldExperience}
            value={site.experience}
            onChange={(experience) => setSite({ ...site, experience })}
            multiline
            previewable
            rows={5}
            {...previewProps}
          />

          <label className="mb-6 block text-sm font-semibold">
            {a.fieldPublicEmail}
            <input
              className="field mt-2 font-normal"
              type="email"
              value={site.publicEmail}
              onChange={(e) =>
                setSite({ ...site, publicEmail: e.target.value })
              }
            />
          </label>

          <div className="mb-2">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">{a.fieldLinks}</h3>
              <button
                type="button"
                className="btn-ghost text-xs"
                onClick={() => addLink()}
              >
                {a.addLink}
              </button>
            </div>
            <p className="mb-3 text-xs text-[var(--text-muted)]">
              {a.linkPresetsHint}
            </p>
            <div className="mb-4 flex flex-wrap gap-2">
              {CONTACT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="archive-chip"
                  onClick={() => addLink(preset)}
                >
                  {preset.labelZh}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-4">
              {site.links.map((link, index) => (
                <div
                  key={index}
                  className="rounded-[var(--radius-card)] border border-[var(--hairline)] p-4"
                >
                  <BilingualField
                    label={a.linkLabel}
                    value={link.label}
                    onChange={(label) => updateLink(index, { label })}
                    {...previewProps}
                  />
                  <label className="mb-3 block text-xs text-[var(--text-muted)]">
                    {a.linkUrl}
                    <input
                      className="field"
                      value={link.url}
                      placeholder={
                        CONTACT_PRESETS.find(
                          (preset) =>
                            preset.labelZh === link.label["zh-Hant"] ||
                            preset.labelHans === link.label["zh-Hans"] ||
                            preset.labelEn === link.label.en,
                        )?.placeholder ?? "https://、電話或 @帳號"
                      }
                      onChange={(e) =>
                        updateLink(index, { url: e.target.value })
                      }
                    />
                  </label>
                  <label className="mb-3 block text-xs text-[var(--text-muted)]">
                    {a.linkOrder}
                    <input
                      type="number"
                      className="field field-narrow"
                      value={link.order}
                      onChange={(e) =>
                        updateLink(index, {
                          order: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="btn-danger-ghost text-xs"
                    onClick={() => removeLink(index)}
                  >
                    {a.removeLink}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </form>
      </CmsModal>
    </CmsCard>

    <CmsCard
      title={a.fieldNow}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-ghost text-sm"
            onClick={() => openNowModal(true)}
          >
            + {a.addNow}
          </button>
          {(site.nowItems ?? []).length > 0 ? (
            <button
              type="button"
              className="btn-ghost text-sm"
              onClick={() => openNowModal(false)}
            >
              {a.editSite}
            </button>
          ) : null}
        </div>
      }
    >
      {loading ? (
        <p className="text-sm text-[var(--text-muted)]">{a.loadingSite}</p>
      ) : (site.nowItems ?? []).length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">—</p>
      ) : (
        <dl className="now-ledger-list">
          {(site.nowItems ?? [])
            .map((item, originalIndex) => ({ item, originalIndex }))
            .sort((x, y) => x.item.order - y.item.order)
            .map(({ item, originalIndex }) => (
              <div
                key={`${originalIndex}-${localizedText(item.label)}-${localizedText(item.text)}`}
                className="now-ledger-row now-admin-row"
              >
                <dt className="now-ledger-key">{localizedText(item.label)}</dt>
                <dd className="now-ledger-value">{localizedText(item.text)}</dd>
                {localizedText(item.note) ? (
                  <span className="now-ledger-note">
                    {localizedText(item.note)}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="btn-danger-ghost now-admin-remove text-xs"
                  disabled={removingNowIndex !== null}
                  onClick={() => void removeSavedNowItem(originalIndex)}
                >
                  {removingNowIndex === originalIndex ? a.saving : a.removeNow}
                </button>
              </div>
            ))}
        </dl>
      )}
      {!nowOpen && !open && message ? (
        <p className="cms-status-pill is-ok mt-3">{message}</p>
      ) : null}
      {!nowOpen && !open && error ? (
        <p className="cms-status-pill is-error mt-3">{error}</p>
      ) : null}

      <CmsModal
        open={nowOpen}
        title={
          nowDrafts.length > 0
            ? `${a.fieldNow} · ${nowDrafts.length}`
            : a.fieldNow
        }
        closeLabel={a.close}
        onClose={() => setNowOpen(false)}
        footer={
          <>
            <button
              type="submit"
              form="now-form"
              className="btn-cta"
              disabled={saving}
            >
              {saving ? a.saving : a.save}
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={addNowDraft}
            >
              + {a.addNow}
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setNowOpen(false)}
            >
              {a.close}
            </button>
            {error ? (
              <span className="cms-status-pill is-error">{error}</span>
            ) : message ? (
              <span className="cms-status-pill is-ok">{message}</span>
            ) : nowDirty ? (
              <span className="cms-status-pill is-warn">{a.nowUnsaved}</span>
            ) : null}
          </>
        }
      >
        <form id="now-form" onSubmit={onSaveNow}>
          {nowDrafts.length === 0 ? (
            <div className="now-editor-empty">
              <p className="text-sm text-[var(--text-muted)]">
                {a.nowEmptyModal}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {nowDrafts.map((entry, index) => {
                const heading = localizedText(entry.item.label);
                return (
                  <div
                    key={entry.uid}
                    ref={(node) => {
                      if (node) {
                        nowCardRefs.current.set(entry.uid, node);
                      } else {
                        nowCardRefs.current.delete(entry.uid);
                      }
                    }}
                    className={`now-editor-card${freshNowUid === entry.uid ? " is-fresh" : ""}`}
                  >
                    <div className="now-editor-card-head">
                      <span className="now-editor-card-title">
                        #{index + 1}
                        {heading ? ` · ${heading}` : ""}
                      </span>
                      <button
                        type="button"
                        className="btn-danger-ghost text-xs"
                        onClick={() => removeNowDraft(entry.uid)}
                      >
                        {a.removeNow}
                      </button>
                    </div>
                    <BilingualField
                      label={a.nowLabel}
                      value={entry.item.label}
                      onChange={(label) => updateNowDraft(entry.uid, { label })}
                      {...previewProps}
                    />
                    <BilingualField
                      label={a.nowText}
                      value={entry.item.text}
                      onChange={(text) => updateNowDraft(entry.uid, { text })}
                      {...previewProps}
                    />
                    <BilingualField
                      label={a.nowNote}
                      value={entry.item.note}
                      onChange={(note) => updateNowDraft(entry.uid, { note })}
                      {...previewProps}
                    />
                    <label className="block text-xs text-[var(--text-muted)]">
                      {a.nowOrder}
                      <input
                        type="number"
                        className="field field-narrow"
                        value={entry.item.order}
                        onChange={(e) =>
                          updateNowDraft(entry.uid, {
                            order: Number(e.target.value) || 0,
                          })
                        }
                      />
                    </label>
                  </div>
                );
              })}
            </div>
          )}
        </form>
      </CmsModal>
    </CmsCard>
    </div>
  );
}
