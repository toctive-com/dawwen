// SPDX-License-Identifier: AGPL-3.0-only
// One file per icon: the index of Lucide would bring all of them into the app.
import type { WorkspaceIcon } from '@dawwen/core';
import type { LucideIcon } from 'lucide-react-native';
import Briefcase from 'lucide-react-native/icons/briefcase';
import Store from 'lucide-react-native/icons/store';
import Utensils from 'lucide-react-native/icons/utensils';
import Coffee from 'lucide-react-native/icons/coffee';
import ShoppingCart from 'lucide-react-native/icons/shopping-cart';
import Truck from 'lucide-react-native/icons/truck';
import Factory from 'lucide-react-native/icons/factory';
import Hammer from 'lucide-react-native/icons/hammer';
import Building2 from 'lucide-react-native/icons/building-2';
import Code from 'lucide-react-native/icons/code';
import Megaphone from 'lucide-react-native/icons/megaphone';
import Camera from 'lucide-react-native/icons/camera';
import Palette from 'lucide-react-native/icons/palette';
import Scissors from 'lucide-react-native/icons/scissors';
import Shirt from 'lucide-react-native/icons/shirt';
import Stethoscope from 'lucide-react-native/icons/stethoscope';
import GraduationCap from 'lucide-react-native/icons/graduation-cap';
import Plane from 'lucide-react-native/icons/plane';
import Car from 'lucide-react-native/icons/car';
import Sprout from 'lucide-react-native/icons/sprout';
import Wallet from 'lucide-react-native/icons/wallet';
import Scale from 'lucide-react-native/icons/scale';
import House from 'lucide-react-native/icons/house';
import User from 'lucide-react-native/icons/user';
import Heart from 'lucide-react-native/icons/heart';

/** The icons that a workspace can have. */
export const WORKSPACE_ICONS: Record<WorkspaceIcon, LucideIcon> = {
  briefcase: Briefcase,
  store: Store,
  utensils: Utensils,
  coffee: Coffee,
  'shopping-cart': ShoppingCart,
  truck: Truck,
  factory: Factory,
  hammer: Hammer,
  'building-2': Building2,
  code: Code,
  megaphone: Megaphone,
  camera: Camera,
  palette: Palette,
  scissors: Scissors,
  shirt: Shirt,
  stethoscope: Stethoscope,
  'graduation-cap': GraduationCap,
  plane: Plane,
  car: Car,
  sprout: Sprout,
  wallet: Wallet,
  scale: Scale,
  house: House,
  user: User,
  heart: Heart,
};
