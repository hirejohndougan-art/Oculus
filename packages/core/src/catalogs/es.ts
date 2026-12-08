/**
 * Spanish (T-139c, T-139b): a DRAFT, written without a fluent speaker's
 * review. Every message here must be read and corrected by someone fluent
 * (and by a person who knows how a museum or archive speaks in their
 * country) before a site offers Spanish to its visitors. A key missing
 * here shows in English; `catalogProblems(EN, ES)` checks the arguments.
 */
import type { MessageCatalog } from "../messages.js";

export const ES: MessageCatalog = Object.freeze({
  // The public pages' words (T-139c).
  "public.in_person": "Disponible para consulta en persona",
  "public.skip": "Saltar al contenido principal",
  "public.not_found.title": "Página no encontrada",
  "public.not_found.text":
    "No hay nada en esta dirección. Puede que esté mal escrita o que la página se haya movido.",
  "public.go_home": "Ir a la página de inicio de {site}",
  "public.news.title": "Noticias",
  "public.news.none": "Todavía no hay noticias.",
  "public.news.all": "Todas las noticias",
  "public.events.title": "Eventos",
  "public.events.none": "No hay eventos próximos.",
  "public.events.all": "Todos los eventos",
  "public.pager.label": "Páginas",
  "public.pager.newer": "Más recientes",
  "public.pager.older": "Más antiguas",
  "public.search.label": "Buscar en la colección",
  "public.search.submit": "Buscar",
  "public.search.placeholder": "Nombres, lugares, temas, números de identificación",
  "public.search.type": "Tipo",
  "public.search.all_types": "Todos los tipos",
  "public.home.try": "Pruebe:",
  "public.home.lead": "Fotografías, documentos, mapas, objetos y más de las colecciones de {site}.",
  "public.home.browse_collection": "Explorar la colección",
  "public.home.browse_everything": "Explorar todo",
  "public.home.records": "{count, plural, one {# registro} other {# registros}}",
  "public.home.collection": "La colección",
  "public.home.empty": "Los registros aparecerán aquí a medida que se publiquen.",
  "public.home.recent": "Novedades",
  "public.home.random": "De la colección",
  "public.password.throttled":
    "Demasiados intentos. Espere {minutes, plural, one {# minuto} other {# minutos}} y vuelva a intentarlo.",
  "public.password.error_prefix": "Error: ",
  "public.password.title": "Este sitio necesita una contraseña",
  "public.password.lead":
    "{site} comparte este sitio con un grupo reducido de personas. Escriba la contraseña que le dieron.",
  "public.password.label": "Contraseña",
  "public.password.open": "Abrir el sitio",
  "public.password.ask": "¿No la tiene? Pídasela a {site}.",
  "public.restricted.title": "Este sitio es de acceso restringido",
  "public.restricted.text":
    "{site} ha limitado quién puede ver este sitio. Si cree que debería poder verlo, consulte con {site}.",
  "public.link_expired.title": "Este enlace ha caducado",
  "public.link_expired.text":
    "Los enlaces que abren el sitio para editarlo sirven una sola vez y durante unos pocos minutos. Vuelva a abrir el sitio desde su Diseño en la administración.",
  "public.part.cut": "No se muestran aquí todas las partes.",
  "public.close": "Cerrar",
  "public.part.none_more": "No hay más partes.",
  "public.search.more": "Más resultados",
  "public.search.back_to_first": "Volver a los primeros resultados",
  "public.search.browse_every": "Explorar todos los registros",
});
