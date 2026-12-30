/** Whether the person is emailed about messages, or about tickets (S-3300, S-3310). */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { t } from "../i18n";
import { INBOX_KEY, MESSAGES, type Inbox } from "./model";
import styles from "./messages.module.css";

export function MailChoice(props: { readonly what: "messages" | "tickets" }) {
  const { what } = props;
  const queries = useQueryClient();
  const [problem, setProblem] = useState<string>();
  // The same reading as the inbox's own first page.
  const inbox = useQuery({
    queryKey: [...INBOX_KEY, "list", ""],
    queryFn: () => api<Inbox>(MESSAGES, { background: true }),
  });
  if (inbox.data === undefined) return null;
  return (
    <>
      <Problem>{problem}</Problem>
      <label className={styles.mail}>
        <input
          type="checkbox"
          checked={inbox.data.mail[what]}
          onChange={(event) => {
            setProblem(undefined);
            api("/api/staff-mail", { method: "PUT", body: { [what]: event.target.checked } }).then(
              () => queries.invalidateQueries({ queryKey: INBOX_KEY }),
              (error: unknown) => {
                setProblem(problemOf(error));
              },
            );
          }}
        />
        {t(what === "messages" ? "messages.email_me" : "tickets.email_me")}
      </label>
    </>
  );
}
