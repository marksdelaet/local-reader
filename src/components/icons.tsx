import type { ComponentType } from 'react';
import {
  AlertCircle as LucideAlertCircle,
  BookOpen as LucideBookOpen,
  Check as LucideCheck,
  CheckCircle2 as LucideCheckCircle2,
  ChevronDown as LucideChevronDown,
  ChevronRight as LucideChevronRight,
  ChevronUp as LucideChevronUp,
  Coffee as LucideCoffee,
  FolderOpen as LucideFolderOpen,
  LibraryBig as LucideLibraryBig,
  ListTree as LucideListTree,
  LockKeyhole as LucideLockKeyhole,
  Minus as LucideMinus,
  Monitor as LucideMonitor,
  Moon as LucideMoon,
  Plus as LucidePlus,
  RefreshCw as LucideRefreshCw,
  Search as LucideSearch,
  Sun as LucideSun,
  Type as LucideType,
  UploadCloud as LucideUploadCloud,
  WifiOff as LucideWifiOff,
  X as LucideX,
  type LucideProps,
} from 'lucide-react';

// lucide-react adds aria-hidden by default. A blank title attribute keeps the SVG clean
// without any ARIA/role attributes; buttons already have their own tooltips where needed.
function plainIcon(Icon: ComponentType<LucideProps>): ComponentType<LucideProps> {
  const Plain = Icon as unknown as ComponentType<Record<string, unknown>>;
  return function PlainIcon(props: LucideProps) {
    return <Plain title="" {...(props as Record<string, unknown>)} />;
  };
}

export const AlertCircle = plainIcon(LucideAlertCircle);
export const BookOpen = plainIcon(LucideBookOpen);
export const Check = plainIcon(LucideCheck);
export const CheckCircle2 = plainIcon(LucideCheckCircle2);
export const ChevronDown = plainIcon(LucideChevronDown);
export const ChevronRight = plainIcon(LucideChevronRight);
export const ChevronUp = plainIcon(LucideChevronUp);
export const Coffee = plainIcon(LucideCoffee);
export const FolderOpen = plainIcon(LucideFolderOpen);
export const LibraryBig = plainIcon(LucideLibraryBig);
export const ListTree = plainIcon(LucideListTree);
export const LockKeyhole = plainIcon(LucideLockKeyhole);
export const Minus = plainIcon(LucideMinus);
export const Monitor = plainIcon(LucideMonitor);
export const Moon = plainIcon(LucideMoon);
export const Plus = plainIcon(LucidePlus);
export const RefreshCw = plainIcon(LucideRefreshCw);
export const Search = plainIcon(LucideSearch);
export const Sun = plainIcon(LucideSun);
export const Type = plainIcon(LucideType);
export const UploadCloud = plainIcon(LucideUploadCloud);
export const WifiOff = plainIcon(LucideWifiOff);
export const X = plainIcon(LucideX);
