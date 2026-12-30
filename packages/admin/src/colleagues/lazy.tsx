/** The people who sign in, for each other (S-3170), each part fetched when shown. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const Everyone = lazyPart(() => import("./Directory"));
const One = lazyPart(() => import("./Person"));
const Edit = lazyPart(() => import("./EditProfile"));
const Card = lazyPart(() => import("./SetUpCard"));

const loading = () => <p role="status">{t("common.loading")}</p>;

/** `/directory`. */
export function DirectoryLazy() {
  return (
    <Suspense fallback={loading()}>
      <Everyone />
    </Suspense>
  );
}

/** `/directory/:userId`. */
export function ColleagueLazy() {
  return (
    <Suspense fallback={loading()}>
      <One />
    </Suspense>
  );
}

/** `/profile` and `/profile/:userId`. */
export function EditProfileLazy() {
  return (
    <Suspense fallback={loading()}>
      <Edit />
    </Suspense>
  );
}

export function SetUpCardLazy(props: { readonly userId: string }) {
  return (
    <Suspense fallback={null}>
      <Card {...props} />
    </Suspense>
  );
}
