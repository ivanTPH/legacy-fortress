"use client";

import Icon from "../../../../components/ui/Icon";
import WishesRecordsWorkspace, { WILL_STATUS_OPTIONS, type WishField } from "../../../../components/wishes/WishesRecordsWorkspace";

const PET_TYPES = ["Cat", "Dog", "Rabbit", "Guinea pig", "Bird", "Horse or pony", "Fish", "Reptile", "Other"].map((label) => ({ value: label.toLowerCase().replace(/[^a-z]+/g, "_"), label }));

const FIELDS: WishField[] = [
  { key: "pet_name", label: "Pet’s name", kind: "text", required: true, placeholder: "e.g. Tilly" },
  { key: "pet_type", label: "Type of pet", kind: "select", options: PET_TYPES, required: true },
  { key: "pet_description", label: "Breed or description", kind: "text", placeholder: "e.g. Grey tabby, 6 years old" },
  { key: "carer_person_id", label: "Who should look after them", kind: "person", help: "Ask them first – it’s a big commitment." },
  { key: "backup_carer_person_id", label: "Backup carer", kind: "person", help: "In case your first choice can’t." },
  { key: "money_for_care", label: "Money set aside for their care (£)", kind: "number", placeholder: "e.g. 2000", help: "To pass on, this needs to be a gift in your Will to the carer." },
  { key: "care_notes", label: "Care notes", kind: "textarea", placeholder: "Food, medication, routine, likes and dislikes" },
  { key: "vet_details", label: "Vet", kind: "text", placeholder: "Practice name and phone" },
  { key: "microchip_number", label: "Microchip number", kind: "text" },
  { key: "pet_insurance", label: "Pet insurance", kind: "text", placeholder: "Insurer and policy number" },
  { key: "in_will", label: "Does your Will say who looks after them?", kind: "select", options: WILL_STATUS_OPTIONS },
];

export default function PetsPage() {
  return <WishesRecordsWorkspace
    categorySlug="pets"
    title="Pets"
    description="Who should look after your pets, and how they like to be cared for."
    addLabel="Add a pet"
    emptyText="No pets added yet."
    guidance={<p>In law a pet is treated as property, so it can’t inherit money itself. The usual way is to leave your pet, and some money for its care, to a person in your Will. These notes work as your wishes alongside it – helpful, but not binding unless your Will says the same.</p>}
    fields={FIELDS}
    titleFrom={(form) => form.pet_name ?? ""}
    photos
    noun={["pet", "pets"]}
    summaryHelp="Add your pets here so your loved ones know who will look after them."
    renderLogo={() => <span className="lf-wishes-pet-mark" aria-hidden="true"><Icon name="pets" size={20} /></span>}
    cardLine={(row, people) => {
      const metadata = row.metadata;
      const carer = people.get(String(metadata.carer_person_id ?? "")) ?? String(metadata.carer_person_id_name ?? "");
      const type = PET_TYPES.find((option) => option.value === metadata.pet_type)?.label ?? "";
      return [type, carer ? `cared for by ${carer}` : "no carer chosen yet"].filter(Boolean).join(" · ");
    }}
    cardAmount={(row) => row.metadata.money_for_care ? `£${Number(row.metadata.money_for_care).toLocaleString("en-GB")}` : null}
  />;
}
