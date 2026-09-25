// ⚙️ [INÍCIO: LIB - ICONS]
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
  EllipsisVertical,
  Bus, Fuel, Bike, CarTaxiFront, CircleParking, Truck, Plane, Hotel, BedDouble, Ticket,
  Coffee, Pizza, Sandwich, Salad, Cake, IceCream, Popcorn, Beer, Wine, Martini,
  UtensilsCrossed, ShoppingBasket, ShoppingCart, Store, QrCode, Gift, PartyPopper,
  Dumbbell, BicepsFlexed, Volleyball, Trophy, Dices, Music, Tv, Clapperboard,
  Stethoscope, Pill, Cross, Activity, Brain, School, Book, BookOpen, Backpack,
  Wifi, Zap, Droplets, Flame, Wrench, Hammer, Shirt, Gem, Watch, Scissors, Briefcase,
  Calculator, Scale, HandCoins, DollarSign, BadgeDollarSign, FileBadge, FileCheck,
  UserPlus, Handshake, HandHeart, Accessibility, Footprints, Baby, Dog, Cat, PawPrint,
  Trees, Leaf, Flower2, Umbrella, Church, Cigarette, Smile,
} from 'lucide-react';

/**
 * Conjunto oficial de ícones do sistema (Lucide — licença ISC, uso comercial).
 * Todos os ícones são referenciados por CHAVE textual, nunca por emoji, para
 * permitir colorir, alinhar e trocar o conjunto sem tocar no restante do código.
 */
// ⚙️ [INÍCIO: LIB - ICONS - ICON NAME]
export type IconName =
  | 'home' | 'utensils' | 'car' | 'heart' | 'graduation' | 'gamepad' | 'repeat'
  | 'wallet' | 'laptop' | 'trendingUp' | 'trendingDown' | 'shoppingBag' | 'receipt'
  | 'folder' | 'piggyBank' | 'banknote' | 'chartColumn' | 'chartLine' | 'landmark'
  | 'creditCard' | 'target' | 'bell' | 'settings' | 'users' | 'user' | 'download'
  | 'upload' | 'link' | 'unlink' | 'refresh' | 'search' | 'menu' | 'more' | 'close' | 'add'
  | 'switch' | 'list' | 'file' | 'spreadsheet' | 'fileType' | 'bot' | 'alert'
  | 'info' | 'mail' | 'phone' | 'shield' | 'shieldCheck' | 'key' | 'monitor'
  | 'trash' | 'arrowRight' | 'loader' | 'sparkles' | 'building' | 'globe' | 'lock'
  | 'calendar' | 'clock' | 'percent' | 'coins' | 'logout' | 'sun' | 'moon'
  | 'sliders' | 'check' | 'badgeCheck' | 'circleAlert' | 'dashboard'
  | 'edit' | 'eye' | 'filter' | 'chartPie' | 'plug' | 'shieldAlert' | 'dollar'
  | 'chevronLeft' | 'chevronRight' | 'chevronDown' | 'chevronUp' | 'panelClose' | 'panelOpen'
  // Catalogo ampliado: moradia, alimentacao, transporte, saude, lazer, compras, dinheiro,
  // pessoas e pets — para as categorias de despesa E de receita terem icone proprio.
  | 'bus' | 'fuel' | 'bike' | 'taxi' | 'parking' | 'truck' | 'plane' | 'hotel' | 'bed'
  | 'ticket' | 'coffee' | 'pizza' | 'sandwich' | 'salad' | 'cake' | 'iceCream' | 'popcorn'
  | 'beer' | 'wine' | 'martini' | 'utensilsCrossed' | 'basket' | 'cart' | 'store' | 'qrCode'
  | 'gift' | 'party' | 'dumbbell' | 'biceps' | 'volleyball' | 'trophy' | 'dices' | 'music'
  | 'tv' | 'clapperboard' | 'stethoscope' | 'pill' | 'cross' | 'activity' | 'brain'
  | 'school' | 'book' | 'bookOpen' | 'backpack' | 'wifi' | 'zap' | 'droplets' | 'flame'
  | 'wrench' | 'hammer' | 'shirt' | 'gem' | 'watch' | 'scissors' | 'briefcase'
  | 'calculator' | 'scale' | 'handCoins' | 'dollarSign' | 'badgeDollar' | 'fileBadge'
  | 'fileCheck' | 'userPlus' | 'handshake' | 'handHeart' | 'accessibility' | 'footprints'
  | 'baby' | 'dog' | 'cat' | 'paw' | 'trees' | 'leaf' | 'flower' | 'umbrella' | 'church'
  | 'cigarette' | 'smile';
// ⚙️ [FIM: LIB - ICONS - ICON NAME]

// ⚙️ [INÍCIO: LIB - ICONS - ICON PROPS]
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
  more: EllipsisVertical,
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
  // Catalogo ampliado
  bus: Bus,
  fuel: Fuel,
  bike: Bike,
  taxi: CarTaxiFront,
  parking: CircleParking,
  truck: Truck,
  plane: Plane,
  hotel: Hotel,
  bed: BedDouble,
  ticket: Ticket,
  coffee: Coffee,
  pizza: Pizza,
  sandwich: Sandwich,
  salad: Salad,
  cake: Cake,
  iceCream: IceCream,
  popcorn: Popcorn,
  beer: Beer,
  wine: Wine,
  martini: Martini,
  utensilsCrossed: UtensilsCrossed,
  basket: ShoppingBasket,
  cart: ShoppingCart,
  store: Store,
  qrCode: QrCode,
  gift: Gift,
  party: PartyPopper,
  dumbbell: Dumbbell,
  biceps: BicepsFlexed,
  volleyball: Volleyball,
  trophy: Trophy,
  dices: Dices,
  music: Music,
  tv: Tv,
  clapperboard: Clapperboard,
  stethoscope: Stethoscope,
  pill: Pill,
  cross: Cross,
  activity: Activity,
  brain: Brain,
  school: School,
  book: Book,
  bookOpen: BookOpen,
  backpack: Backpack,
  wifi: Wifi,
  zap: Zap,
  droplets: Droplets,
  flame: Flame,
  wrench: Wrench,
  hammer: Hammer,
  shirt: Shirt,
  gem: Gem,
  watch: Watch,
  scissors: Scissors,
  briefcase: Briefcase,
  calculator: Calculator,
  scale: Scale,
  handCoins: HandCoins,
  dollarSign: DollarSign,
  badgeDollar: BadgeDollarSign,
  fileBadge: FileBadge,
  fileCheck: FileCheck,
  userPlus: UserPlus,
  handshake: Handshake,
  handHeart: HandHeart,
  accessibility: Accessibility,
  footprints: Footprints,
  baby: Baby,
  dog: Dog,
  cat: Cat,
  paw: PawPrint,
  trees: Trees,
  leaf: Leaf,
  flower: Flower2,
  umbrella: Umbrella,
  church: Church,
  cigarette: Cigarette,
  smile: Smile,
};

/**
 * Lista de opções para seletores de ícone (categoria, conta e meta).
 *
 * Ordenada por tema para facilitar a busca: moradia → alimentação → transporte → saúde →
 * estudo/trabalho → lazer → compras → dinheiro → pessoas/pets → outros. Ícones puramente de
 * interface (lixeira, fechar, engrenagem...) ficam de fora de propósito.
 */
export const iconOptions: { name: IconName; label: string }[] = [
  // Moradia e contas de casa
  { name: 'home', label: 'Casa' },
  { name: 'building', label: 'Prédio' },
  { name: 'bed', label: 'Moradia' },
  { name: 'store', label: 'Comércio' },
  { name: 'zap', label: 'Energia' },
  { name: 'droplets', label: 'Água' },
  { name: 'flame', label: 'Gás' },
  { name: 'wifi', label: 'Internet' },
  { name: 'phone', label: 'Telefone/Celular' },
  { name: 'wrench', label: 'Manutenção' },
  { name: 'hammer', label: 'Reforma' },
  { name: 'trees', label: 'Área verde' },
  { name: 'leaf', label: 'Sustentável' },
  { name: 'flower', label: 'Jardim' },
  { name: 'umbrella', label: 'Seguros' },
  { name: 'church', label: 'Doações' },

  // Alimentação
  { name: 'utensils', label: 'Alimentação' },
  { name: 'utensilsCrossed', label: 'Restaurante' },
  { name: 'coffee', label: 'Café' },
  { name: 'pizza', label: 'Pizza' },
  { name: 'sandwich', label: 'Lanche' },
  { name: 'salad', label: 'Saudável' },
  { name: 'cake', label: 'Doces/Festa' },
  { name: 'iceCream', label: 'Sorvete' },
  { name: 'popcorn', label: 'Cinema' },
  { name: 'beer', label: 'Bar' },
  { name: 'wine', label: 'Vinhos' },
  { name: 'martini', label: 'Drinks' },
  { name: 'basket', label: 'Supermercado' },
  { name: 'cart', label: 'Compras do mês' },

  // Transporte
  { name: 'car', label: 'Carro' },
  { name: 'taxi', label: 'Aplicativo/Táxi' },
  { name: 'bus', label: 'Ônibus' },
  { name: 'fuel', label: 'Combustível' },
  { name: 'bike', label: 'Bicicleta' },
  { name: 'parking', label: 'Estacionamento' },
  { name: 'truck', label: 'Frete' },
  { name: 'plane', label: 'Viagem' },
  { name: 'ticket', label: 'Passagens/Ingressos' },
  { name: 'hotel', label: 'Hotel' },

  // Saúde
  { name: 'heart', label: 'Saúde' },
  { name: 'stethoscope', label: 'Consulta' },
  { name: 'pill', label: 'Farmácia' },
  { name: 'cross', label: 'Hospital' },
  { name: 'activity', label: 'Exames' },
  { name: 'brain', label: 'Saúde mental' },
  { name: 'accessibility', label: 'Acessibilidade' },
  { name: 'footprints', label: 'Bem-estar' },

  // Educação e trabalho
  { name: 'graduation', label: 'Educação' },
  { name: 'school', label: 'Escola/Faculdade' },
  { name: 'book', label: 'Livros' },
  { name: 'bookOpen', label: 'Estudo' },
  { name: 'backpack', label: 'Material escolar' },
  { name: 'laptop', label: 'Trabalho/Software' },
  { name: 'briefcase', label: 'Freelance' },
  { name: 'qrCode', label: 'Pix/Cobrança' },

  // Lazer
  { name: 'gamepad', label: 'Games' },
  { name: 'dices', label: 'Diversão' },
  { name: 'music', label: 'Música' },
  { name: 'tv', label: 'Streaming/TV' },
  { name: 'clapperboard', label: 'Cinema/Shows' },
  { name: 'volleyball', label: 'Esporte' },
  { name: 'dumbbell', label: 'Academia' },
  { name: 'biceps', label: 'Musculação' },
  { name: 'trophy', label: 'Conquista' },
  { name: 'gift', label: 'Presentes' },
  { name: 'party', label: 'Festa' },
  { name: 'sparkles', label: 'Beleza/Estética' },

  // Compras
  { name: 'shoppingBag', label: 'Compras' },
  { name: 'shirt', label: 'Vestuário' },
  { name: 'gem', label: 'Joias' },
  { name: 'watch', label: 'Acessórios' },
  { name: 'scissors', label: 'Cabelo/Estética' },
  { name: 'receipt', label: 'Notas/Recibos' },

  // Dinheiro, investimentos e impostos
  { name: 'wallet', label: 'Carteira' },
  { name: 'banknote', label: 'Dinheiro' },
  { name: 'coins', label: 'Moedas' },
  { name: 'handCoins', label: 'Recebimentos' },
  { name: 'piggyBank', label: 'Poupança' },
  { name: 'dollar', label: 'Receita' },
  { name: 'dollarSign', label: 'Salário' },
  { name: 'badgeDollar', label: 'Comissão/Bônus' },
  { name: 'percent', label: 'Juros/Taxas' },
  { name: 'trendingUp', label: 'Investimentos' },
  { name: 'trendingDown', label: 'Perdas' },
  { name: 'chartColumn', label: 'Rendimentos' },
  { name: 'chartPie', label: 'Dividendos' },
  { name: 'chartLine', label: 'Análise' },
  { name: 'landmark', label: 'Banco/Tributos' },
  { name: 'creditCard', label: 'Cartão' },
  { name: 'calculator', label: 'Contabilidade' },
  { name: 'scale', label: 'Jurídico/Impostos' },
  { name: 'fileBadge', label: 'Licenças' },
  { name: 'fileCheck', label: 'Contratos' },

  // Pessoas e pets
  { name: 'users', label: 'Equipe' },
  { name: 'userPlus', label: 'Novo cliente' },
  { name: 'handshake', label: 'Parceria' },
  { name: 'handHeart', label: 'Apoio' },
  { name: 'baby', label: 'Filhos' },
  { name: 'dog', label: 'Cachorro' },
  { name: 'cat', label: 'Gato' },
  { name: 'paw', label: 'Pet' },
  { name: 'smile', label: 'Pessoal' },

  // Outros
  { name: 'folder', label: 'Outros' },
  { name: 'target', label: 'Meta' },
  { name: 'repeat', label: 'Assinaturas' },
  { name: 'calendar', label: 'Agenda' },
  { name: 'clock', label: 'Horas' },
  { name: 'info', label: 'Informação' },
  { name: 'alert', label: 'Alerta' },
  { name: 'shield', label: 'Proteção' },
  { name: 'lock', label: 'Segurança' },
  { name: 'globe', label: 'Internacional' },
];

/** Componente único para renderizar qualquer ícone do sistema. */
// ⚙️ [FIM: LIB - ICONS - ICON PROPS]
// ⚙️ [INÍCIO: LIB - ICONS - ICON]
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
// ⚙️ [FIM: LIB - ICONS - ICON]

// ⚙️ [FIM: LIB - ICONS]
