import { Suspense } from "react";
import LinkedWelcomeClient from "./LinkedWelcomeClient";

export default function LinkedWelcomePage() {
  return (
    <Suspense fallback={null}>
      <LinkedWelcomeClient />
    </Suspense>
  );
}
