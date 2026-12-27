import type { ImageResponse } from '../../files/services/files.service.js';
import type { Lang } from '../../i18n/messages.js';
import { localize } from '../../i18n/translate.js';
import type { Clinic } from '../clinic.entity.js';
import type { PlaceImage } from '../services/clinic-images.service.js';

const toPlace = (
  place: Clinic,
  images: Map<string, PlaceImage[]>,
  lang: Lang,
) => ({
  id: place.id,
  name: localize(lang, place.nameAr, place.nameEn),
  phone: place.phone,
  whatsapp: place.whatsapp,
  email: place.email,
  address: localize(lang, place.addressAr, place.addressEn),
  mapUrl: place.mapUrl,
  images: images.get(place.id) ?? [],
});

export const toClinicPage = (
  clinic: Clinic,
  branches: Clinic[],
  logo: ImageResponse | null,
  images: Map<string, PlaceImage[]>,
  lang: Lang,
) => ({
  ...toPlace(clinic, images, lang),
  slug: clinic.slug,
  about: localize(lang, clinic.aboutAr, clinic.aboutEn),
  logo,
  facebookUrl: clinic.facebookUrl,
  instagramUrl: clinic.instagramUrl,
  tiktokUrl: clinic.tiktokUrl,
  branches: branches.map((branch) => toPlace(branch, images, lang)),
});
