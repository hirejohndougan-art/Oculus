/**
 * Asks a person who has no profile yet to make one (S-3170), at the top of
 * their Home, until they do or say "later" (`GET /api/me` says which).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, TextLink } from "../components/ui";
import { ME_KEY } from "../frame/useMe";
import { t } from "../i18n";
import { directoryPath, type OwnColleague } from "./model";
import styles from "./colleagues.module.css";

export default function SetUpCard(props: { readonly userId: string }) {
  const { userId } = props;
  const queries = useQueryClient();
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <section className={styles.setUp} aria-labelledby="set-up-profile">
      <div>
        {/* Not a heading: the page's own comes first. */}
        <p id="set-up-profile" className={styles.name}>
          {t("colleagues.set_up")}
        </p>
        <p className={styles.quiet}>{t("colleagues.set_up_help")}</p>
      </div>
      <p>
        <TextLink href="/profile">{t("colleagues.set_up_now")}</TextLink>
        <Button
          variant="link"
          onPress={() => {
            setGone(true);
            // Not kept is no harm: they are asked again next time.
            api<OwnColleague>(directoryPath(userId, "/profile"), {
              method: "PUT",
              body: { later: true },
              ifNoneMatch: true,
            }).then(
              () => queries.invalidateQueries({ queryKey: ME_KEY }),
              () => undefined,
            );
          }}
        >
          {t("colleagues.set_up_later")}
        </Button>
      </p>
    </section>
  );
}
