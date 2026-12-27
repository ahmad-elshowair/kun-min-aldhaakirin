import { fetchAdhkarByTypeV2 } from "@/actions";
import Dhikr from "@/components/dhikr/Dhikr";
import DhikrEmptyState from "@/components/dhikr/DhikrEmptyState";
import { TTimingType } from "@/definitions";
import { FC } from "react";

const typeToRpcName: Record<string, string> = {
  morning: "morning",
  evening: "evening",
  sleep: "sleeping",
  prayer: "prayer",
};

interface IDhikrListProps {
  type?: TTimingType | string;
  emptyBackHref?: string;
}

const DhikrList: FC<IDhikrListProps> = async ({
  type = "morning",
  emptyBackHref,
}) => {
  const rpcTypeName = typeToRpcName[type] ?? type;
  const result = await fetchAdhkarByTypeV2(rpcTypeName);

  if (!result.ok) {
    throw new Error("ADHKAR_LOAD_FAILED");
  }

  if (result.data.length === 0) {
    return <DhikrEmptyState backHref={emptyBackHref} />;
  }

  return (
    <section className="w-full px-5 flex flex-col gap-5">
      {result.data.map((dhikr) => (
        <Dhikr key={dhikr.id} {...dhikr} />
      ))}
    </section>
  );
};

export default DhikrList;
