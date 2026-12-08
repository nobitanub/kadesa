import { Skeleton } from "@/components/ui/skeleton";

export default function AppLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Memuat halaman">
      <Skeleton className="h-8 w-48" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Skeleton className="h-kpi-mobile md:h-kpi-desktop" />
        <Skeleton className="h-kpi-mobile md:h-kpi-desktop" />
        <Skeleton className="h-kpi-mobile md:h-kpi-desktop" />
        <Skeleton className="h-kpi-mobile md:h-kpi-desktop" />
      </div>
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
