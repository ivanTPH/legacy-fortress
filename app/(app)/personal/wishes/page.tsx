"use client";

import SectionWorkspace from "../../../../components/sections/SectionWorkspace";

export default function PersonalWishesPage() {
  return (
    <SectionWorkspace
      sectionKey="personal"
      categoryKey="wishes"
      title="Personal wishes"
      subtitle="Record personal wishes and guidance for family, executors, and advisers."
      addLabel="Add a wish"
      noun={["wish", "wishes"]}
      summaryHelp="Add your personal wishes here so your loved ones know what matters to you."
      backHref="/funeral-wishes"
      backLabel="Funeral & wishes"
      icon="favorite"
      showValue={false}
      detailsLabel="Your wish"
    />
  );
}

