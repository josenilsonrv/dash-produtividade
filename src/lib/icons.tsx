import type { ComponentType } from 'react';
import {
  Home, Utensils, Car, HeartPulse, GraduationCap, Gamepad2, Repeat, Wallet, Laptop,
  TrendingUp, TrendingDown, ShoppingBag, Receipt, Folder, PiggyBank, Banknote,
  ChartColumn, ChartLine, Landmark, CreditCard, Target, Bell, Settings, Users, User,
  Download, Upload, Link, Unlink, RefreshCw, Search, Menu, X, Plus, ArrowLeftRight,
  ClipboardList, FileText, FileSpreadsheet, FileType, Bot, CheckCircle2, AlertTriangle,
  Info, Mail, Smartphone, Shield, ShieldCheck, Key, Monitor, Trash2, ArrowRight,
  Loader2, Sparkles, Building2, Globe, Lock, Calendar, Clock, Percent, Coins, LogOut,
  Sun, Moon, SlidersHorizontal, BadgeCheck, CircleAlert, LayoutDashboard,
  Pencil, Eye, Filter, ChartPie, Plug, ShieldAlert, CircleDollarSign,
  ChevronLeft, ChevronRight, ChevronDown, ChevronUp, PanelLeftClose, PanelLeftOpen,
} from 'lucide-react';

/**
 * Conjunto oficial de ícones do sistema (Lucide — licença ISC, uso comercial).
 * Todos os ícones são referenciados por CHAVE textual, nunca por emoji, para
 * permitir colorir, alinhar e trocar o conjunto sem tocar no restante do código.
 */
export type IconName =
  | 'home' | 'utensils' | 'car' | 'heart' | 'graduation' | 'gamepad' | 'repeat'
  | 'wallet' | 'laptop' | 'trendingUp' | 'trendingDown' | 'shoppingBag' | 'receipt'
  | 'folder' | 'piggyBank' | 'banknote' | 'chartColumn' | 'chartLine' | 'landmark'
  | 'creditCard' | 'target' | 'bell' | 'settings' | 'users' | 'user' | 'download'
  | 'upload' | 'link' | 'unlink' | 'refresh' | 'search' | 'menu' | 'close' | 'add'
  | 'switch' | 'list' | 'file' | 'spreadsheet' | 'fileType' | 'bot' | 'alert'
  | 'info' | 'mail' | 'phone' | 'shield' | 'shieldCheck' | 'key' | 'monitor'
  | 'trash' | 'arrowRight' | 'loader' | 'sparkles' | 'building' | 'globe' | 'lock'
  | 'calendar' | 'clock' | 'percent' | 'coins' | 'logout' | 'sun' | 'moon'
  | 'sliders' | 'check' | 'badgeCheck' | 'circleAlert' | 'dashboard'
  | 'edit' | 'eye' | 'filter' | 'chartPie' | 'plug' | 'shieldAlert' | 'dollar'
  | 'chevronLeft' | 'chevronRight' | 'chevronDown' | 'chevronUp' | 'panelClose' | 'panelOpen';

export interface IconProps {
  className?: string;
  size?: number | string;
  strokeWidth?: number;
}

export const iconRegistry: Record<IconName, ComponentType<IconProps>> = {
  home: Home,
  utensils: Utensils,
  car: Car,
  heart: HeartPulse,
  graduation: GraduationCap,
  gamepad: Gamepad2,
  repeat: Repeat,
  wallet: Wallet,
  laptop: Laptop,
  trendingUp: TrendingUp,
  trendingDown: TrendingDown,
  shoppingBag: ShoppingBag,
  receipt: Receipt,
  folder: Folder,
  piggyBank: PiggyBank,
  banknote: Banknote,
  chartColumn: ChartColumn,
  chartLine: ChartLine,
  landmark: Landmark,
  creditCard: CreditCard,
  target: Target,
  bell: Bell,
  settings: Settings,
  users: Users,
  user: User,
  download: Download,
  upload: Upload,
  link: Link,
  unlink: Unlink,
  refresh: RefreshCw,
  search: Search,
  menu: Menu,
  close: X,
  add: Plus,
  switch: ArrowLeftRight,
  list: ClipboardList,
  file: FileText,
  spreadsheet: FileSpreadsheet,
  fileType: FileType,
  bot: Bot,
  alert: AlertTriangle,
  info: Info,
  mail: Mail,
  phone: Smartphone,
  shield: Shield,
  shieldCheck: ShieldCheck,
  key: Key,
  monitor: Monitor,
  trash: Trash2,
  arrowRight: ArrowRight,
  loader: Loader2,
  sparkles: Sparkles,
  building: Building2,
  globe: Globe,
  lock: Lock,
  calendar: Calendar,
  clock: Clock,
  percent: Percent,
  coins: Coins,
  logout: LogOut,
  sun: Sun,
  moon: Moon,
  sliders: SlidersHorizontal,
  check: CheckCircle2,
  badgeCheck: BadgeCheck,
  circleAlert: CircleAlert,
  dashboard: LayoutDashboard,
  edit: Pencil,
  eye: Eye,
  filter: Filter,
  chartPie: ChartPie,
  plug: Plug,
  shieldAlert: ShieldAlert,
  dollar: CircleDollarSign,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  chevronDown: ChevronDown,
  chevronUp: ChevronUp,
  panelClose: PanelLeftClose,
  panelOpen: PanelLeftOpen,
};

/** Lista de opções para seletores de ícone (ex.: cadastro de categoria/meta). */
export const iconOptions: { name: IconName; label: string }[] = [
  { name: 'home', label: 'Casa' },
  { name: 'utensils', label: 'Alimentação' },
  { name: 'car', label: 'Transporte' },
  { name: 'heart', label: 'Saúde' },
  { name: 'graduation', label: 'Educação' },
  { name: 'gamepad', label: 'Lazer' },
  { name: 'repeat', label: 'Assinaturas' },
  { name: 'wallet', label: 'Carteira' },
  { name: 'laptop', label: 'Trabalho' },
  { name: 'trendingUp', label: 'Investimentos' },
  { name: 'shoppingBag', label: 'Compras' },
  { name: 'receipt', label: 'Impostos' },
  { name: 'piggyBank', label: 'Poupança' },
  { name: 'banknote', label: 'Dinheiro' },
  { name: 'landmark', label: 'Banco' },
  { name: 'creditCard', label: 'Cartão' },
  { name: 'target', label: 'Meta' },
  { name: 'coins', label: 'Moedas' },
  { name: 'folder', label: 'Outros' },
];

/** Componente único para renderizar qualquer ícone do sistema. */
export const Icon: ComponentType<IconProps & { name: IconName }> = ({
  name,
  className = '',
  size = 20,
  strokeWidth = 2,
}) => {
  const Glyph = iconRegistry[name] ?? Folder;
  return <Glyph className={className} size={size} strokeWidth={strokeWidth} />;
};

/** Garante que o valor seja uma chave de ícone válida (fallback: pasta). */
export const resolveIcon = (value: string): IconName =>
  (value in iconRegistry ? (value as IconName) : 'folder');

