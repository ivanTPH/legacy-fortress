"use client";

import SectionWorkspace from "../../../components/sections/SectionWorkspace";

export default function CarsTransportPage() {
  return (
    <SectionWorkspace
      sectionKey="cars_transport"
      categoryKey="records"
      title="Cars & Transport"
      backHref="/vault/personal"
      backLabel="Possessions"
      subtitle="Track vehicles, ownership details, finance, insurance, and key transport documentation."
      addLabel="Add transport record"
      noun={["vehicle", "vehicles"]}
      summaryHelp="Add your vehicles here so your loved ones can find what’s yours."
      icon="directions_car"
      extraFields={[
        { key: "registration_number", label: "Registration number" },
        { key: "serial_number", label: "Body serial number" },
        { key: "kept_location", label: "Kept location" },
      ]}
    />
  );
}
