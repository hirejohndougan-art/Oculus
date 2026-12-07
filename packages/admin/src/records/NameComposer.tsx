/**
 * "Build the name from its parts" for a person, family or organization
 * (T-138b2, D-295): the parts DACS 10.1 and LCNAF use, the name as it will
 * read, and a button that puts it in the record's title. The parts aren't
 * stored; the title is the authorized form.
 */
import { useState } from "react";
import { Button } from "../components/ui";
import { TextInput } from "./controls";
import { EMPTY_NAME_PARTS, composeName, type NameParts } from "./nameComposer";
import styles from "./Records.module.css";

export function NameComposer(props: {
  readonly agentType: string;
  readonly onUse: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [parts, setParts] = useState<NameParts>(EMPTY_NAME_PARTS);
  const set = (key: keyof NameParts) => (value: string) => {
    setParts((p) => ({ ...p, [key]: value }));
  };
  if (!open) {
    return (
      <div className={styles.wide}>
        <Button
          variant="link"
          onPress={() => {
            setOpen(true);
          }}
        >
          Build the name from its parts
        </Button>
      </div>
    );
  }
  const type = props.agentType === "" ? "person" : props.agentType;
  const name = composeName(type, parts);
  return (
    <fieldset className={`${styles.fieldset} ${styles.wide}`}>
      <legend className={styles.legend}>The authorized form of the name</legend>
      <p className={styles.meta}>
        In the order the Library of Congress's name headings use (DACS 10.1). The title is public
        once the record is published, so leave out what shouldn't be shown, such as a living
        person's birth date or a family's address.
      </p>
      <div className={styles.parts}>
        <TextInput
          label={type === "person" ? "Surname, or the one name" : "Name"}
          value={parts.name}
          onChange={set("name")}
          maxLength={300}
        />
        {type === "person" ? (
          <>
            <TextInput
              label="Forenames"
              value={parts.forenames}
              onChange={set("forenames")}
              maxLength={300}
            />
            <TextInput
              label="Fuller form of initials"
              help="Thomas, for T."
              value={parts.fullerForm}
              onChange={set("fullerForm")}
              maxLength={300}
            />
            <TextInput
              label="Title or epithet"
              help="Jr., Captain, King of England"
              value={parts.title}
              onChange={set("title")}
              maxLength={300}
            />
          </>
        ) : null}
        {type === "organization" ? (
          <TextInput
            label="Subordinate units"
            help="One per line, from the highest down."
            value={parts.subordinate}
            onChange={set("subordinate")}
            multiline
          />
        ) : null}
        <TextInput
          label="Dates"
          help="1880-1950, 1946-, active 1890, or EDTF such as 1880/1950."
          value={parts.dates}
          onChange={set("dates")}
          maxLength={300}
        />
        {type === "person" ? null : (
          <TextInput label="Place" value={parts.place} onChange={set("place")} maxLength={300} />
        )}
        {type === "family" ? (
          <TextInput
            label="Prominent member"
            value={parts.prominentMember}
            onChange={set("prominentMember")}
            maxLength={300}
          />
        ) : null}
      </div>
      <p aria-live="polite">
        {name === "" ? (
          "Type the name to see the heading."
        ) : (
          <>
            Reads: <strong>{name}</strong>
          </>
        )}
      </p>
      <div>
        <Button
          variant="secondary"
          isDisabled={name === ""}
          onPress={() => {
            props.onUse(name);
            setOpen(false);
          }}
        >
          Use as the title
        </Button>{" "}
        <Button
          variant="link"
          onPress={() => {
            setOpen(false);
          }}
        >
          Close
        </Button>
      </div>
    </fieldset>
  );
}
