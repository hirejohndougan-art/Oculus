/**
 * `/profile`, and `/profile/:userId` for system managers (S-3170, John's
 * mockup): one's photo, name, contact details and days, on about one screen.
 * What a site tells the public about someone is another page (T-201).
 */
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOutletContext, useParams } from "react-router";
import {
  STAFF_CONTACTS,
  STAFF_DAYS,
  STAFF_REACH,
  type StaffContact,
} from "@oculus/core/staff-profile-parts";
import { ApiError, api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button, Note, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { ME_KEY } from "../frame/useMe";
import { useUnsavedChanges } from "../idle/unsaved";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { Avatar } from "./Avatar";
import {
  DIRECTORY_KEY,
  bodyOf,
  dayName,
  directoryPath,
  formOf,
  profileKey,
  type OwnColleague,
  type ProfileForm,
} from "./model";
import { readAsDataUrl, squarePhoto } from "./photo";
import styles from "./colleagues.module.css";

interface Picked {
  readonly source: string;
  readonly zoom: number;
}

function Form(props: { readonly person: OwnColleague; readonly mine: boolean }) {
  const { mine } = props;
  const queries = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [person, setPerson] = useState(props.person);
  const [form, setForm] = useState(() => formOf(props.person));
  /** A new picture; null to take the photo off; undefined to leave it. */
  const [picked, setPicked] = useState<Picked | null>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string>();
  const dirty = picked !== undefined || JSON.stringify(form) !== JSON.stringify(formOf(person));
  useUnsavedChanges(dirty);
  const id = person.userId;

  const change = (part: Partial<ProfileForm>) => {
    setSaved(false);
    setForm((f) => ({ ...f, ...part }));
  };
  const text = (
    key: "displayName" | "title" | "about" | "subjects" | StaffContact,
    max: number,
    extra: { help?: string; multiline?: boolean; isRequired?: boolean } = {},
  ) => (
    <TextInput
      label={t(`colleagues.field.${key}`)}
      value={form[key]}
      maxLength={max}
      onChange={(value) => {
        change({ [key]: value });
      }}
      {...extra}
    />
  );

  async function choose(chosen: File | undefined) {
    if (chosen === undefined) return;
    setProblem(undefined);
    setSaved(false);
    try {
      const source = await readAsDataUrl(chosen);
      // Refused now, not at Save, when it isn't a picture this browser can read.
      await squarePhoto(source, 1);
      setPicked({ source, zoom: 1 });
    } catch {
      setProblem(t("colleagues.photo_unreadable"));
    }
  }

  async function save() {
    setBusy(true);
    setSaved(false);
    setProblem(undefined);
    let now = person;
    try {
      if (picked !== undefined) {
        const photo = picked === null ? null : await squarePhoto(picked.source, picked.zoom);
        now = await api<OwnColleague>(directoryPath(id, "/photo"), {
          method: "PUT",
          body: { photo },
        });
        // The words are still as typed; only the version moved on.
        setPerson({ ...person, photo: now.photo, version: now.version });
        setPicked(undefined);
      }
      now = await api<OwnColleague>(directoryPath(id, "/profile"), {
        method: "PUT",
        body: bodyOf(form),
        ...(now.version === 0 ? { ifNoneMatch: true } : { ifMatch: now.version }),
      });
      setPerson(now);
      setForm(formOf(now));
      setSaved(true);
      queries.setQueryData(profileKey(id), now);
      await Promise.all([
        queries.invalidateQueries({ queryKey: DIRECTORY_KEY }),
        // The name in the bar.
        ...(mine ? [queries.invalidateQueries({ queryKey: ME_KEY })] : []),
      ]);
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  const photo = picked === null ? null : person.photo;
  return (
    <>
      <section className={records.panel} aria-label={t("colleagues.identity")}>
        <div className={styles.identity}>
          <div className={styles.photo}>
            <Avatar
              person={{ userId: id, displayName: form.displayName, photo }}
              size="large"
              picked={picked ?? undefined}
            />
            <input
              ref={file}
              type="file"
              accept="image/*"
              hidden
              aria-label={t("colleagues.photo_choose")}
              onChange={(event) => {
                void choose(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <Button variant="secondary" onPress={() => file.current?.click()}>
              {t("colleagues.photo_choose")}
            </Button>
            {picked === undefined || picked === null ? null : (
              <input
                type="range"
                min="1"
                max="3"
                step="0.05"
                value={picked.zoom}
                aria-label={t("colleagues.photo_closer")}
                onChange={(event) => {
                  setPicked({ ...picked, zoom: Number(event.target.value) });
                }}
              />
            )}
            {photo !== null || (picked !== undefined && picked !== null) ? (
              <Button
                variant="link"
                onPress={() => {
                  setSaved(false);
                  setPicked(person.photo === null ? undefined : null);
                }}
              >
                {t("colleagues.photo_remove")}
              </Button>
            ) : null}
          </div>
          <div className={styles.stack}>
            {text("displayName", 200, { isRequired: true })}
            {text("title", 200)}
          </div>
          <div className={styles.stack}>
            {text("about", 2_000, { multiline: true })}
            {text("subjects", 2_000, { help: t("colleagues.subjects_help") })}
          </div>
        </div>
      </section>
      <div className={styles.columns}>
        <section className={records.panel} aria-labelledby="colleague-contact">
          <div>
            <h2 id="colleague-contact" className={records.sectionTitle}>
              {t("colleagues.contact")}
            </h2>
            <p className={styles.quiet}>{t("colleagues.contact_help")}</p>
          </div>
          {STAFF_CONTACTS.map((key) => (
            <div key={key} className={styles.contact}>
              {text(key, key === "address" ? 300 : key === "email" ? 254 : 40)}
              <Choice
                label={
                  <>
                    {t("colleagues.who_sees")}
                    <span className={styles.unseen}> {t(`colleagues.field.${key}`)}</span>
                  </>
                }
                value={form.private.includes(key) ? "managers" : "everyone"}
                options={[
                  { id: "everyone", label: t("colleagues.everyone") },
                  { id: "managers", label: t("colleagues.managers") },
                ]}
                onChange={(value) => {
                  change({
                    private: STAFF_CONTACTS.filter((c) =>
                      c === key ? value === "managers" : form.private.includes(c),
                    ),
                  });
                }}
              />
            </div>
          ))}
        </section>
        <section className={records.panel} aria-labelledby="colleague-reach">
          <h2 id="colleague-reach" className={records.sectionTitle}>
            {t("colleagues.reaching")}
          </h2>
          <fieldset className={styles.picks}>
            <legend>{t("colleagues.reach")}</legend>
            {/* Messages come with S-3300; until then nobody can be reached by one. */}
            {STAFF_REACH.filter((way) => way !== "message").map((way) => (
              <label key={way} className={styles.pick}>
                <input
                  type="radio"
                  name="reach"
                  checked={form.reach === way}
                  onChange={() => {
                    change({ reach: way });
                  }}
                />
                {t(`colleagues.reach.${way}`)}
              </label>
            ))}
          </fieldset>
          <fieldset className={styles.picks}>
            <legend>{t("colleagues.days")}</legend>
            {STAFF_DAYS.map((day) => (
              <label key={day} className={styles.pick}>
                <input
                  type="checkbox"
                  checked={form.days.includes(day)}
                  onChange={(event) => {
                    const on = event.target.checked;
                    change({
                      days: STAFF_DAYS.filter((d) => (d === day ? on : form.days.includes(d))),
                    });
                  }}
                />
                {dayName(day)}
              </label>
            ))}
          </fieldset>
          {mine ? (
            <p className={styles.quiet}>
              {t("colleagues.public_is_separate")}{" "}
              <TextLink href="/my-profile">{t("frame.my_profile")}</TextLink>
            </p>
          ) : null}
        </section>
      </div>
      <Problem>{problem}</Problem>
      <div aria-live="polite">
        {saved && !dirty ? <Note tone="green">{t("my_profile.saved")}</Note> : null}
      </div>
      {dirty ? (
        <div className={styles.bar}>
          <span>{t("colleagues.unsaved")}</span>
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              setPicked(undefined);
              setForm(formOf(person));
              setProblem(undefined);
            }}
          >
            {t("colleagues.undo")}
          </Button>
          <Button variant="primary" isDisabled={busy} onPress={() => void save()}>
            {t("colleagues.save")}
          </Button>
        </div>
      ) : null}
    </>
  );
}

export default function EditProfile() {
  const { me } = useOutletContext<FrameContext>();
  const { userId = me.userId } = useParams();
  const mine = userId === me.userId;
  const found = useQuery({
    queryKey: profileKey(userId),
    queryFn: () => api<OwnColleague>(directoryPath(userId, "/profile")),
  });
  const refused = found.error instanceof ApiError && [403, 404].includes(found.error.status);
  return (
    <>
      <div className={styles.head}>
        <div>
          <h1 className={records.pageTitle}>
            {mine || found.data === undefined
              ? t("colleagues.mine")
              : t("colleagues.theirs", { name: found.data.displayName })}
          </h1>
          <p className={styles.quiet}>
            {mine ? t("colleagues.mine_help") : t("colleagues.theirs_help")}
          </p>
        </div>
        <TextLink href={`/directory/${userId}`}>{t("colleagues.as_others")}</TextLink>
      </div>
      {found.data === undefined ? (
        found.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Problem>{refused ? t("colleagues.nobody_there") : problemOf(found.error)}</Problem>
        )
      ) : (
        <Form key={userId} person={found.data} mine={mine} />
      )}
    </>
  );
}
