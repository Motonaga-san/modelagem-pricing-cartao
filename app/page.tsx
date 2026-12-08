import PricingLab from "@/components/PricingLab";
import { getLabDataset } from "@/lib/labDataset";

export default function Page() {
  return <PricingLab data={getLabDataset()} />;
}
