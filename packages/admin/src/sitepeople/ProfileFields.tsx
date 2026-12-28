/**
 * One public profile's fields (T-201): each with its own "Show on the public
 * site", off until ticked. A manager also chooses the photo from the site's
 * images; someone editing their own keeps the one there or takes it off.
 */
import { useQuery } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api } from "../api";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import settings from "../settings/Settings.module.css";
import { siteMediaKey } from "../sitedesign/MediaTab";
import type { SiteMedia } from "../sitedesign/types";
import type { ProfileField, ProfileForm } from "./model";
import { pictureWords } from "../sitedesign/pictureWords";

export function Tick(props: {
  readonly label: string;
  readonly name?: string;
  readonly on: boolean;
  readonly onChange: (on: boolean) => void;
}) {
  return (
    <CheckboxField
      isSelected={props.on}
      onChange={props.onChange}
      {...(props.name === undefined ? {} : { "aria-label": props.name })}
    >
      <CheckboxButton className={settings.check}>
        <span className={settings.box} aria-hidden="true" />
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

export function ProfileFields(props: {
  readonly siteId: string;
  readonly form: ProfileForm;
  readonly onChange: (form: ProfileForm) => void;
  /** Whether the person may choose among the site's images. */
  readonly mayChoosePhoto: boolean;
}) {
  const { form, onChange, siteId } = props;
  const media = useQuery({
    queryKey: siteMediaKey(siteId),
    queryFn: async () =>
      (await api<{ media: SiteMedia[] }>(`/api/sites/${encodeURIComponent(siteId)}/media`)).media,
    enabled: props.mayChoosePhoto,
  });
  const show = (field: ProfileField) => (
    <Tick
      label={t("site_people.show")}
      name={t("site_people.show_field", { field: t(`site_people.field.${field}`) })}
      on={form.show.includes(field)}
      onChange={(on) => {
        onChange({
          ...form,
          show: on ? [...form.show, field] : form.show.filter((f) => f !== field),
        });
      }}
    />
  );
  type Text = Exclude<keyof ProfileForm, "show" | "photoMediaId">;
  const text = (key: Text, max: number, extra: { help?: string; multiline?: boolean } = {}) => (
    <TextInput
      label={t(`site_people.field.${key}`)}
      value={form[key]}
      maxLength={max}
      onChange={(value) => {
        onChange({ ...form, [key]: value });
      }}
      {...extra}
    />
  );
  return (
    <>
      {text("name", 200, { help: t("site_people.name_help") })}
      {text("title", 200)}
      {show("title")}
      {props.mayChoosePhoto ? (
        <Choice
          label={t("site_people.field.photo")}
          help={t("site_people.photo_help")}
          value={form.photoMediaId}
          options={[
            { id: "", label: t("site_people.no_photo") },
            ...(media.data ?? []).map((m) => ({ id: m.id, label: pictureWords(m) })),
          ]}
          onChange={(photoMediaId) => {
            onChange({
              ...form,
              photoMediaId,
              show: photoMediaId === "" ? form.show.filter((f) => f !== "photo") : form.show,
            });
          }}
        />
      ) : (
        <p className={records.meta}>
          {form.photoMediaId === ""
            ? t("site_people.photo_by_manager")
            : t("site_people.photo_there")}
        </p>
      )}
      {form.photoMediaId === "" ? null : show("photo")}
      {text("biography", 20_000, { help: t("site_people.biography_help"), multiline: true })}
      {show("biography")}
      {text("expertise", 2_100, { help: t("site_people.expertise_help"), multiline: true })}
      {show("expertise")}
      {text("since", 4)}
      {text("until", 4, { help: t("site_people.until_help") })}
      {show("years")}
      <p className={records.meta}>{t("site_people.contact_help")}</p>
      {text("email", 254)}
      {show("email")}
      {text("phone", 40)}
      {show("phone")}
      {text("website", 500)}
      {show("website")}
    </>
  );
}
