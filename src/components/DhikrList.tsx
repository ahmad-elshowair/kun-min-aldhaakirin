import { fetchAzkarByType } from "@/actions";
import Dhikr from "@/components/Dhikr";
import { TTimingType } from "@/definitions";
import { FC } from "react";

const typeToRpcName: Record<string, string> = {
  morning: "morning",
  evening: "evening",
  sleep: "sleeping",
  prayer: "prayer",
};

interface IDhikrListProps {
  type?: TTimingType;
}

const DhikrList: FC<IDhikrListProps> = async ({ type = "morning" }) => {
  const rpcTypeName = typeToRpcName[type] ?? type;
  const response = await fetchAzkarByType(rpcTypeName);

  return (
    <section className="w-full px-5 flex flex-col gap-5">
      {response.map((dhikr, index) => (
        <Dhikr key={dhikr.id || `dhikr-${index}`} {...dhikr} />
      ))}
    </section>
  );
};

export default DhikrList;
