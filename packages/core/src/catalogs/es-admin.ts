/**
 * The staff admin's words in Spanish (T-139b, S-467): a DRAFT written by
 * Claude, not yet read by a fluent speaker (see es.ts). Every word the admin
 * has in English, except the page builder's (es-late.ts). The server never
 * loads this file: `@oculus/core/all-words`.
 */
export const ES_ADMIN: Readonly<Record<string, string>> = Object.freeze({
  "admin.components.organization_picker.which_organization_do_you_want":
    "¿En qué organización quiere trabajar?",
  "admin.frame.home.choose_a_site": "Elija un sitio",
  "admin.frame.home.each_site_keeps_its_own":
    "Cada sitio guarda sus propios objetos. Elija aquel en el que va a trabajar; puede cambiarlo en cualquier momento desde el menú «Oculus».",
  "admin.frame.home.you_don_t_have_a":
    "Todavía no tiene un rol en ningún sitio. Pida a un administrador del sistema que le asigne uno.",
  "admin.frame.home.your_sites": "Sus sitios",
  "admin.frame.not_found.there_s_no_page_here": "Aquí no hay ninguna página",
  "admin.frame.not_found.check_the_address_or_choose":
    "Compruebe la dirección o elija una página del menú.",
  "admin.frame.not_found.system_settings_sites": "Configuración del sistema › Sitios",
  "admin.frame.site_home.site_not_available": "Sitio no disponible",
  "admin.frame.site_home.that_site_isn_t_one":
    "Ese sitio no es uno de los que puede abrir. Elija uno de los suyos en el menú.",
  "admin.frame.site_home.unit_not_found": "Unidad no encontrada",
  "admin.frame.site_home.there_is_no_such_archival":
    "No existe esa unidad archivística en este sitio.",
  "admin.frame.site_home.back_to_collections": "Volver a las colecciones",
  "admin.frame.site_home.set_not_found": "Conjunto no encontrado",
  "admin.frame.site_home.there_is_no_such_set": "No existe ese conjunto.",
  "admin.frame.site_home.back_to_sets": "Volver a los conjuntos",
  "admin.frame.site_home.authority_not_found": "Registro de autoridad no encontrado",
  "admin.frame.site_home.there_is_no_such_authority":
    "No existe ese registro de autoridad en este sitio.",
  "admin.frame.site_home.back_to_authorities": "Volver a las autoridades",
  "admin.frame.site_home.record_not_found": "Registro no encontrado",
  "admin.frame.site_home.there_is_no_such_record":
    "No existe ese registro, o no es uno de los que puede abrir.",
  "admin.frame.site_home.back_to_item_records": "Volver a los registros de objetos",
  "admin.frame.site_home.shared_item_not_found": "Objeto compartido no encontrado",
  "admin.frame.site_home.there_is_no_such_shared":
    "No existe ese objeto compartido, o ya no se comparte con este sitio.",
  "admin.frame.site_home.back_to_shared_items": "Volver a los objetos compartidos",
  "admin.frame.site_lock.enter_the_site_s_password":
    "Escriba la contraseña del sitio para trabajar en él. Su administrador del sistema puede decirle cuál es. Seguirá con el sitio abierto hasta que cierre la sesión o cambie la contraseña.",
  "admin.frame.site_lock.the_password_was_set_or":
    "La contraseña se puso o se cambió mientras trabajaba aquí. Lo que tenía abierto se conserva, con todo lo que había escrito, y vuelve cuando escriba la contraseña.",
  "admin.frame.site_lock.site_password": "Contraseña del sitio",
  "admin.frame.site_lock.open_site": "Abrir el sitio",
  "admin.frame.site_selector.choose_a_site": "Elija un sitio",
  "admin.frame.site_selector.site": "Sitio",
  "admin.frame.update_notice.close_this_notice": "Cerrar este aviso",
  "admin.frame.update_notice.hide_this_notice": "Ocultar este aviso",
  "admin.frame.update_notice.it_doesn_t_change_the":
    "No cambia la base de datos. Se ha descargado y comprobado, y puede instalarse desde la pestaña Actualizaciones.",
  "admin.frame.update_notice.it_doesn_t_change_the_2":
    "No cambia la base de datos, así que puede instalarse desde la pestaña Actualizaciones.",
  "admin.frame.view_public_site.ask_a_system_manager_to":
    "Pida a un administrador del sistema que le dé una en Configuración del sistema › Sitios.",
  "admin.frame.view_public_site.system_settings_sites": "Configuración del sistema › Sitios",
  "admin.frame.view_public_site.view_public_site": "Ver el sitio público",
  "admin.idle.idle_guard.are_you_still_there": "¿Sigue ahí?",
  "admin.idle.idle_guard.you_have_changes_that_aren":
    "Tiene cambios sin guardar. Se perderán cuando se cierre su sesión.",
  "admin.idle.idle_guard.stay_signed_in": "Mantener la sesión abierta",
  "admin.people.admin_nav.administration": "Administración",
  "admin.people.audit.audit_trail": "Registro de auditoría",
  "admin.people.audit.every_change_to_records_their":
    "Cada cambio en registros, sus archivos, lugares y recursos compartidos, personas y ajustes que puede ver, del más reciente al más antiguo. Los registros eliminados conservan aquí su historial.",
  "admin.people.audit.you_don_t_have_a": "No tiene un rol que muestre el registro de auditoría.",
  "admin.people.audit.filter_the_audit_trail": "Filtrar el registro de auditoría",
  "admin.people.audit.person": "Persona",
  "admin.people.audit.anyone": "Cualquiera",
  "admin.people.audit.record_id": "ID del registro",
  "admin.people.audit.from": "Desde",
  "admin.people.audit.to": "Hasta",
  "admin.people.audit.show": "Mostrar",
  "admin.people.audit.loading": "Cargando…",
  "admin.people.audit.no_changes_match": "Ningún cambio coincide.",
  "admin.people.audit.changes_newest_first": "Cambios, del más reciente al más antiguo",
  "admin.people.audit.when": "Cuándo",
  "admin.people.audit.who": "Quién",
  "admin.people.audit.what": "Qué",
  "admin.people.audit.details": "Detalles",
  "admin.people.audit.the_server_s_command_line": "La línea de comandos del servidor",
  "admin.people.audit.oculus_s_daily_clean_up": "La limpieza diaria de Oculus",
  "admin.people.audit.oculus_another_database_used_the":
    "Oculus (otra base de datos usó la carpeta de archivos)",
  "admin.people.audit.someone_at_the_other_organization": "Alguien de la otra organización",
  "admin.people.audit.someone_at_the_other_site": "Alguien del otro sitio",
  "admin.people.audit.oculus_automatically": "Oculus (automáticamente)",
  "admin.people.audit.a_former_system_manager": "Un antiguo administrador del sistema",
  "admin.people.audit.oculus_s_virus_scanner": "El análisis antivirus de Oculus",
  "admin.people.audit.oculus": "Oculus",
  "admin.people.audit.someone_outside_this_organization": "Alguien ajeno a esta organización",
  "admin.people.audit.show_older_changes": "Mostrar cambios más antiguos",
  "admin.people.invite.invite_someone": "Invitar a alguien",
  "admin.people.invite.only_system_managers_can_invite":
    "Solo los administradores del sistema pueden invitar a personas.",
  "admin.people.invite.they_get_an_email_with":
    "Recibirán un correo con un enlace para unirse a esta organización. Asígneles roles cuando se hayan unido.",
  "admin.people.invite.invitation": "Invitación",
  "admin.people.invite.their_email_address": "Su dirección de correo electrónico",
  "admin.people.invite.the_link_works_for": "El enlace funciona durante",
  "admin.people.invite.send_the_invitation": "Enviar la invitación",
  "admin.people.invite.back_to_people": "Volver a las personas",
  "admin.people.people_list.people": "Personas",
  "admin.people.people_list.only_system_managers_and_site":
    "Solo los administradores del sistema y de los sitios pueden ver a las personas.",
  "admin.people.people_list.loading": "Cargando…",
  "admin.people.people_list.everyone_in_this_organization":
    "Todas las personas de esta organización.",
  "admin.people.people_list.people_who_work_on_the":
    "Personas que trabajan en los sitios que usted administra, y personas que aún no tienen rol.",
  "admin.people.people_list.invite_someone": "Invitar a alguien",
  "admin.people.people_list.only_the_first_2_000": "Solo se muestran las primeras 2000 personas.",
  "admin.people.people_list.name": "Nombre",
  "admin.people.people_list.email": "Correo electrónico",
  "admin.people.people_list.roles": "Roles",
  "admin.people.people_list.last_signed_in": "Último acceso",
  "admin.people.people_list.disabled": "Desactivada",
  "admin.people.people_list.system_manager": "Administrador del sistema",
  "admin.people.people_list.not_shown": "No se muestra",
  "admin.people.people_list.no_role": "Sin rol",
  "admin.people.person.no_such_person": "No existe esa persona",
  "admin.people.person.person": "Persona",
  "admin.people.person.there_is_no_such_person":
    "No existe esa persona entre las que puede ver aquí.",
  "admin.people.person.back_to_people": "Volver a las personas",
  "admin.people.person.loading": "Cargando…",
  "admin.people.person.no_role_yet_a_system":
    "Todavía sin rol. Un administrador del sistema da a la persona su primer rol; después podrá ver sus datos y administrar sus roles en sus sitios.",
  "admin.people.person.roles": "Roles",
  "admin.people.person.no_roles_you_can_see": "Ningún rol que usted pueda ver.",
  "admin.people.person.remove": "Quitar…",
  "admin.people.person.they_lose_what_this_role":
    "Pierde de inmediato lo que este rol le permite hacer.",
  "admin.people.person.give_a_role": "Asignar un rol",
  "admin.people.person.role": "Rol",
  "admin.people.person.choose_a_role": "Elija un rol",
  "admin.people.person.site": "Sitio",
  "admin.people.person.choose_a_site": "Elija un sitio",
  "admin.people.person.every_site": "Todos los sitios",
  "admin.people.person.give_the_role": "Asignar el rol",
  "admin.people.person.two_step_sign_in": "Acceso en dos pasos",
  "admin.people.person.not_in_use_never_set":
    "Sin uso: nunca se configuró, o se restableció y aún no se ha vuelto a configurar.",
  "admin.people.person.recent_wrong_code_alerts": "Avisos recientes de código incorrecto",
  "admin.people.person.email_not_sent_yet": "correo aún no enviado",
  "admin.people.person.reset_two_step_sign_in": "Restablecer el acceso en dos pasos…",
  "admin.people.person.reset_their_two_step_sign": "¿Restablecer su acceso en dos pasos?",
  "admin.people.person.your_own_code_from_your":
    "Su propio código (de su aplicación) o uno de sus códigos de recuperación",
  "admin.people.person.password": "Contraseña",
  "admin.people.person.send_a_password_reset_link":
    "Enviar un enlace para restablecer la contraseña…",
  "admin.people.person.send_them_a_password_reset":
    "¿Enviarle un enlace para restablecer la contraseña?",
  "admin.people.person.the_link_goes_to_their":
    "El enlace va a su propia dirección de correo; usted nunca lo ve.",
  "admin.people.person.i_have_confirmed_who_they": "He confirmado quién es por otro medio",
  "admin.people.person.sessions": "Sesiones",
  "admin.people.person.not_signed_in_anywhere": "No ha iniciado sesión en ninguna parte.",
  "admin.people.person.a_browser": "Un navegador",
  "admin.people.person.sign_them_out_everywhere": "Cerrar todas sus sesiones…",
  "admin.people.person.sign_them_out_everywhere_2": "¿Cerrar todas sus sesiones?",
  "admin.people.person.every_session_they_have_ends":
    "Todas sus sesiones terminan ahora, en todas las organizaciones.",
  "admin.people.person.system_manager": "Administrador del sistema",
  "admin.people.person.confirm": "Confirmar…",
  "admin.people.person.cancel_the_request": "Cancelar la solicitud…",
  "admin.people.person.cancel_this_request": "¿Cancelar esta solicitud?",
  "admin.people.person.make_a_system_manager": "Hacer administrador del sistema…",
  "admin.people.person.make_them_a_system_manager": "¿Hacerle administrador del sistema?",
  "admin.people.person.what_should_happen": "¿Qué debe ocurrir?",
  "admin.people.person.account": "Cuenta",
  "admin.people.person.enable_the_account": "Activar la cuenta…",
  "admin.people.person.disable_the_account": "Desactivar la cuenta…",
  "admin.people.person.disable_this_account": "¿Desactivar esta cuenta?",
  "admin.people.person.enable_this_account": "¿Activar esta cuenta?",
  "admin.people.person.they_can_t_sign_in":
    "No podrá iniciar sesión en ninguna organización y todas sus sesiones terminan ahora. Sus roles se conservan.",
  "admin.people.person.they_can_sign_in_again":
    "Podrá volver a iniciar sesión con su contraseña y su acceso en dos pasos.",
  "admin.people.reauth.confirm_it_s_you": "Confirme que es usted",
  "admin.people.reauth.for_changes_to_people": "Para cambios en las personas",
  "admin.people.reauth.your_password": "Su contraseña",
  "admin.people.reauth.code_from_your_app_or":
    "Código de su aplicación, o un código de recuperación",
  "admin.people.reauth.confirm_and_continue": "Confirmar y continuar",
  "admin.people.reauth.cancel": "Cancelar",
  "admin.people.reauth.email_me_a_code": "Enviarme un código por correo",
  "admin.people.reauth.with_provider": "Confirmar con {label}",
  "admin.people.reauth.provider_tab":
    "Inicie sesión con {label} en la pestaña nueva. Luego vuelva aquí y escriba su código de Oculus.",
  "admin.people.reauth.use_password": "Usar mi contraseña",
  "admin.people.roles.roles": "Roles",
  "admin.people.roles.only_system_managers_and_site":
    "Solo los administradores del sistema y de los sitios pueden ver los roles.",
  "admin.people.roles.loading": "Cargando…",
  "admin.people.roles.what_each_role_lets_a":
    "Lo que cada rol permite hacer a una persona en el sitio donde lo tiene. Solo los administradores del sistema cambian la configuración del sistema, los sitios, las plantillas y los vocabularios.",
  "admin.people.roles.these_are_oculus_s_built":
    "Estos son los roles integrados de Oculus y no se pueden cambiar. Los roles propios llegarán en una actualización posterior.",
  "admin.people.roles.built_in_roles_and_what": "Roles integrados y lo que permiten",
  "admin.people.roles.role": "Rol",
  "admin.people.roles.yes": "Sí",
  "admin.people.roles.no": "No",
  "admin.people.shared.cancel": "Cancelar",
  "admin.readingroom.reading_room.reading_room_screens": "Pantallas de la sala de lectura",
  "admin.readingroom.reading_room.researchers": "Investigadores",
  "admin.readingroom.reading_room.checkouts": "Préstamos",
  "admin.readingroom.reading_room.reading_room": "Sala de lectura",
  "admin.readingroom.reading_room.researcher": "Investigador",
  "admin.readingroom.reading_room.rules_agreed_by": "Normas aceptadas por",
  "admin.readingroom.reading_room.add_researcher": "Añadir investigador",
  "admin.readingroom.reading_room.save_researcher": "Guardar investigador",
  "admin.readingroom.reading_room.people_who_visit_the_reading":
    "Personas que visitan la sala de lectura. Privado: solo el personal con el permiso de investigadores ve esta lista, y nunca es pública.",
  "admin.readingroom.reading_room.add_a_researcher": "Añadir un investigador",
  "admin.readingroom.reading_room.no_researchers_yet": "Todavía no hay investigadores.",
  "admin.readingroom.reading_room.name": "Nombre",
  "admin.readingroom.reading_room.affiliation": "Afiliación",
  "admin.readingroom.reading_room.topic": "Tema",
  "admin.readingroom.reading_room.rules_agreed": "Normas aceptadas",
  "admin.readingroom.reading_room.no": "No",
  "admin.readingroom.reading_room.only_the_first_researchers_are":
    "Solo se muestran los primeros investigadores.",
  "admin.readingroom.reading_room.a_researcher_of_the_reading":
    "Un investigador de la sala de lectura.",
  "admin.readingroom.reading_room.visits": "Visitas",
  "admin.readingroom.reading_room.day_of_the_visit": "Día de la visita",
  "admin.readingroom.reading_room.record_a_visit": "Registrar una visita",
  "admin.readingroom.reading_room.no_visits_recorded": "No hay visitas registradas.",
  "admin.readingroom.reading_room.requests_and_checkouts": "Solicitudes y préstamos",
  "admin.readingroom.reading_room.enter_a_request": "Introducir una solicitud",
  "admin.readingroom.reading_room.request": "Solicitud",
  "admin.readingroom.reading_room.box_folder_or_item": "Caja, carpeta u objeto",
  "admin.readingroom.reading_room.note": "Nota",
  "admin.readingroom.reading_room.add_the_request": "Añadir la solicitud",
  "admin.readingroom.reading_room.delete_this_researcher": "Eliminar este investigador",
  "admin.readingroom.reading_room.on_the_researcher_s_request":
    "A petición del investigador: se eliminan el investigador y sus visitas. Esto no se puede deshacer.",
  "admin.readingroom.reading_room.delete_this_researcher_2": "¿Eliminar este investigador?",
  "admin.readingroom.reading_room.their_record_and_visits_are":
    "Su registro y sus visitas se eliminan definitivamente.",
  "admin.readingroom.reading_room.nothing_here": "No hay nada aquí.",
  "admin.readingroom.reading_room.asked_for": "Solicitado",
  "admin.readingroom.reading_room.where_it_stands": "Estado",
  "admin.readingroom.reading_room.actions": "Acciones",
  "admin.readingroom.reading_room.a_record_you_can_t": "Un registro que no puede abrir",
  "admin.readingroom.reading_room.what_researchers_asked_for_and":
    "Lo que pidieron los investigadores y lo que está fuera en la sala de lectura. A la hora de cierre, «Fuera ahora» es lo que no ha vuelto.",
  "admin.readingroom.reading_room.show": "Mostrar",
  "admin.frame.frame.oculus": "Oculus",
  "admin.frame.frame.you_are_still_signed_in_problem": "Su sesión sigue iniciada: {problem}",
  "admin.frame.frame.you_are_signed_out": "Su sesión está cerrada.",
  "admin.frame.frame.you_weren_t_signed_in_anywhere": "No tenía ninguna otra sesión iniciada.",
  "admin.frame.frame.signed_out_of_n_other_sessions":
    "Se cerró {ended, plural, one {# sesión más} other {# sesiones más}}. Esta sigue iniciada.",
  "admin.frame.frame.account_display_name": "Cuenta: {displayName}",
  "admin.frame.not_found.segment_isn_t_any_site_s":
    "{segment}/ no es la dirección pública de ningún sitio, así que llegó a la administración.",
  "admin.frame.not_found.its_public_pages_are_at_address":
    "sus páginas públicas están en {address}",
  "admin.frame.not_found.give_a_site_its_public_address":
    "Asigne a un sitio su dirección pública en {link}.",
  "admin.frame.site_home.this_site_belongs_to_organization_name":
    "Este sitio pertenece a {organizationName}. Oculus mantiene separados los registros de cada organización, así que usted trabaja en una a la vez.",
  "admin.frame.site_home.work_in_organization_name": "Trabajar en {organizationName}",
  "admin.frame.site_lock.that_isn_t_this_site_s": "Esa no es la contraseña de este sitio.",
  "admin.frame.site_lock.this_site_isn_t_there_for": "Este sitio ya no está disponible para usted.",
  "admin.frame.site_lock.this_site_has_no_password_any":
    "Este sitio ya no tiene contraseña. Abriéndolo…",
  "admin.frame.site_lock.the_site_s_password_changed_just":
    "La contraseña del sitio cambió hace un momento. Pida la nueva e intente de nuevo.",
  "admin.frame.site_lock.this_site_s_password_has_to":
    "Hay que volver a establecer la contraseña de este sitio antes de que alguien pueda ingresarla. Pida a su administrador del sistema que la establezca en Configuración.",
  "admin.frame.site_lock.site_name_has_a_password": "{siteName} tiene contraseña",
  "admin.frame.update_notice.it_changes_the_database_it":
    "Cambia la base de datos. Ya se descargó y se verificó, y está lista para instalarse con npm run release -- install en el servidor.",
  "admin.frame.update_notice.it_changes_the_database_so":
    "Cambia la base de datos, así que nunca se instala automáticamente: después de descargarla y verificarla, instálela con npm run release -- install en el servidor.",
  "admin.frame.update_notice.getting_the_new_version_ready": "preparando la nueva versión",
  "admin.frame.update_notice.backing_up_the_database":
    "haciendo la copia de seguridad de la base de datos",
  "admin.frame.update_notice.applying_the_database_changes":
    "aplicando los cambios a la base de datos",
  "admin.frame.update_notice.giving_the_site_s_database_user":
    "otorgando sus permisos al usuario de la base de datos del sitio",
  "admin.frame.update_notice.copying_the_admin_s_files_into":
    "copiando en su lugar los archivos de la administración",
  "admin.frame.update_notice.switching_to_the_new_version": "cambiando a la nueva versión",
  "admin.frame.update_notice.commit_commit": "commit {commit}",
  "admin.frame.update_notice.version_version": "versión {version}",
  "admin.frame.update_notice.oculus_was_updated_to_what": "Oculus se actualizó a {what}.",
  "admin.frame.update_notice.the_update_to_what_didn_t": "La actualización a {what} no terminó.",
  "admin.frame.update_notice.it_finished_at": "Terminó {at}.",
  "admin.frame.update_notice.updating": "actualizando",
  "admin.frame.update_notice.the_database_was_backed_up_first":
    "Primero se hizo una copia de seguridad de la base de datos, en {backup}.",
  "admin.frame.update_notice.it_stopped_at_while_step_so":
    "Se detuvo {at} mientras estaba {step}, así que el sitio sigue en su versión.{what}",
  "admin.frame.update_notice.what_only_system_managers_see_this":
    "{what} Solo los administradores del sistema ven esto.",
  "admin.frame.update_notice.oculus_version_is_available": "Oculus {version} está disponible.",
  "admin.frame.update_notice.published_published_at": "publicada {publishedAt}",
  "admin.frame.update_notice.built_built_at_what_only_system":
    "Compilada {builtAt}{what}. Solo los administradores del sistema ven esto.",
  "admin.frame.update_notice.an_automatic_update_to_this_version":
    "Falló una actualización automática a esta versión{what}",
  "admin.frame.view_public_site.this_site_has_no_public_address":
    "Este sitio todavía no tiene dirección pública",
  "admin.frame.view_public_site.a_system_manager_gives_it_one":
    "Un administrador del sistema le asigna una en Configuración del sistema › Sitios, o en la configuración del servidor.",
  "admin.frame.view_public_site.name_visitors_can_t_see_its":
    "{name} Los visitantes no pueden ver sus páginas hasta que tenga una.",
  "admin.frame.view_public_site.give_it_one_under_link": "Asígnele una en {link}.",
  "admin.frame.view_public_site.view_public_site_of_site_name":
    "Ver el sitio público de {siteName}",
  "admin.frame.view_public_site.label_opens_in_a_new_tab": "{label} (se abre en una pestaña nueva)",
  "admin.frame.view_public_site.opens_in_a_new_tab": "(se abre en una pestaña nueva)",
  "admin.idle.idle_guard.n_seconds": "{n, plural, one {# segundo} other {# segundos}}",
  "admin.idle.idle_guard.n_minutes": "{minutes, plural, one {un minuto} other {# minutos}}",
  "admin.idle.idle_guard.changes_that_weren_t_saved_were":
    "Los cambios que no se guardaron se perdieron.",
  "admin.idle.idle_guard.you_were_signed_out_because_oculus":
    "Se cerró su sesión porque no se usó Oculus durante {span}.{lost}",
  "admin.idle.idle_guard.oculus_wasn_t_used_for_span":
    "No se usó Oculus durante {span}, así que se borró esta pantalla. Inicie sesión para continuar.{lost}",
  "admin.idle.idle_guard.you_signed_out_in_another_tab": "Cerró sesión en otra pestaña.{lost}",
  "admin.idle.idle_guard.your_sign_in_has_ended_sign":
    "Su sesión terminó. Inicie sesión de nuevo.{lost}",
  "admin.idle.idle_guard.you_ll_be_signed_out_in": "Su sesión se cerrará en {n}.",
  "admin.idle.idle_guard.you_ll_be_signed_out_in_2":
    "Su sesión se cerrará en {left} porque no se ha usado Oculus durante un rato.",
  "admin.people.audit.restored": "Restaurado después de eliminarse",
  "admin.people.invite.no_role_from_here":
    "Quien se invita desde aquí se une sin rol: asígnele uno desde su página. Agregar un miembro del equipo, en Asistentes guiados, envía el rol con la invitación.",
  "admin.people.invite.an_invitation_is_on_its_way":
    "Hay una invitación en camino a {email}. Funciona hasta {expiresAt}.",
  "admin.people.invite.n_days": "{value, plural, one {# día} other {# días}}",
  "admin.people.people_list.n_people": "{count, plural, one {# persona} other {# personas}}",
  "admin.people.person.this_system_manager_signs_in":
    "Este administrador del sistema inicia sesión con códigos enviados por correo, que son menos seguros que una aplicación de autenticación: cualquiera que pueda leer su correo podría iniciar sesión en su nombre. Mientras use códigos por correo, no puede restablecer las aplicaciones de autenticación de otras personas. Se recomienda una aplicación de autenticación, aunque no es obligatoria.",
  "admin.people.person.emailed_to_them_and_the":
    "enviado por correo a la persona y a los administradores del sistema",
  "admin.people.person.covered_by_an_earlier_email": "cubierto por un correo anterior",
  "admin.people.person.or_while_the_sign_in":
    ", o bien, mientras las reglas de inicio de sesión permitan solo contraseña, iniciar sesión solo con su contraseña",
  "admin.people.person.you_sign_in_with_your":
    "Usted inicia sesión solo con su contraseña, así que no puede restablecer la aplicación de autenticación de nadie ni el inicio de sesión en dos pasos de un administrador del sistema. Debe hacerlo un administrador del sistema que tenga configurado el inicio de sesión en dos pasos.",
  "admin.people.person.this_person_has_no_two":
    "Esta persona no tiene en uso el inicio de sesión en dos pasos. Quien lea su buzón podría elegir una contraseña nueva, configurar el inicio de sesión en dos pasos y así apoderarse de la cuenta. Primero confirme su identidad de otra forma, por ejemplo, por teléfono o en persona.",
  "admin.people.person.waiting_for_a_code": " (esperando un código)",
  "admin.people.person.they_manage_every_organization_person":
    "Administra todas las organizaciones, personas y configuraciones de este servidor. Otro administrador del sistema debe confirmar que se le quite el cargo o se le desactive.",
  "admin.people.person.not_a_system_manager_a":
    "No es administrador del sistema. Un administrador del sistema administra todas las organizaciones, personas y configuraciones de este servidor.",
  "admin.people.person.make_them_an_ordinary_account": "convertirla en una cuenta común",
  "admin.people.person.disable_their_account": "desactivar su cuenta",
  "admin.people.person.confirm_they_stop_being_a":
    "Confirmar: ¿deja de ser administrador del sistema?",
  "admin.people.person.confirm_disable_this_system_manager":
    "Confirmar: ¿desactivar la cuenta de este administrador del sistema?",
  "admin.people.person.only_someone_who_has_been":
    "Solo puede confirmarlo alguien que ya fuera administrador del sistema desde una semana antes de que se pidiera.",
  "admin.people.person.ask_to_demote_or_disable": "Pedir quitar el cargo o desactivar…",
  "admin.people.person.they_will_manage_every_organization":
    "Administrará todas las organizaciones, personas y configuraciones de este servidor. Para quitarle el cargo después se necesitará un segundo administrador del sistema.",
  "admin.people.person.ask_another_system_manager_to":
    "¿Pedir a otro administrador del sistema que confirme?",
  "admin.people.person.nothing_changes_until_another_system":
    "Nada cambia hasta que otro administrador del sistema lo confirme con su propio código.",
  "admin.people.person.a_system_manager_s_account":
    "La cuenta de un administrador del sistema se desactiva solo cuando otro administrador del sistema lo confirma: pídalo arriba, en Administrador del sistema.",
  "admin.people.person.a_site_you_manage": "Un sitio que usted administra",
  "admin.people.person.disabled": "Desactivada",
  "admin.people.person.member_since_added_at_last_signed":
    "Miembro desde {addedAt}. Último inicio de sesión: {lastSignInAt}.",
  "admin.people.person.remove_grant_text": "¿Quitar {grantText}?",
  "admin.people.person.remove_the_role": "Quitar el rol",
  "admin.people.person.the_role_was_removed": "Se quitó el rol.",
  "admin.people.person.the_role_was_given": "Se asignó el rol.",
  "admin.people.person.with_codes_sent_by_email": "con códigos enviados por correo",
  "admin.people.person.with_an_authenticator_app": "con una aplicación de autenticación",
  "admin.people.person.set_up_enrolled_at_what": "Configurado {enrolledAt}{what}.",
  "admin.people.person.someone_typed_wrong_codes_for_this":
    "Alguien escribió códigos incorrectos para esta cuenta {recentAlerts, plural, one {# vez} other {# veces}} en los últimos 30 días (la última, {lastAlertAt}). Si no fue la persona titular, es posible que alguien más conozca su contraseña.",
  "admin.people.person.at_n_wrong_codes_what":
    "{at}: {failures, plural, one {# código incorrecto} other {# códigos incorrectos}}, {what}",
  "admin.people.person.reset_two_step_sign_in_2": "Restablecer el inicio de sesión en dos pasos",
  "admin.people.person.two_step_sign_in_was_reset":
    "Se restableció el inicio de sesión en dos pasos. Se cerraron todas sus sesiones y va en camino a su correo un código de configuración.",
  "admin.people.person.two_step_sign_in_was_reset_2":
    "Se restableció el inicio de sesión en dos pasos y se cerraron sus sesiones, pero el correo no se envió. Restablezca de nuevo para enviar otro.",
  "admin.people.person.their_authenticator_and_recovery_codes_stop":
    "Su autenticador y sus códigos de recuperación dejan de funcionar y se cierran todas sus sesiones. Lo configura de nuevo con un código de un solo uso enviado a su correo{what}.",
  "admin.people.person.send_the_link": "Enviar el enlace",
  "admin.people.person.a_reset_link_is_on_its":
    "Va en camino a su correo un enlace para restablecer la contraseña. Funciona durante 30 minutos.",
  "admin.people.person.signed_in_signed_in_at_last":
    "Inició sesión {signedInAt}, último uso {lastSeenAt}",
  "admin.people.person.sign_them_out": "Cerrar su sesión",
  "admin.people.person.signed_out_of_n_sessions":
    "Se cerró {ended, plural, one {# sesión} other {# sesiones}}.",
  "admin.people.person.requested_by_name_asked_requested_at":
    "{requestedByName} pidió {requestedAt} {what}. Espera que otro administrador del sistema lo confirme, hasta {expiresAt}.",
  "admin.people.person.confirm_2": "Confirmar",
  "admin.people.person.done_they_are_no_longer_a":
    "Listo: ya no es administrador del sistema y se cerró su sesión.",
  "admin.people.person.done_their_account_is_disabled_and":
    "Listo: su cuenta está desactivada y se cerraron todas sus sesiones.",
  "admin.people.person.cancel_the_request_2": "Cancelar la solicitud",
  "admin.people.person.the_request_is_cancelled_nothing_changed":
    "La solicitud se canceló. Nada cambió.",
  "admin.people.person.make_a_system_manager_2": "Nombrar administrador del sistema",
  "admin.people.person.they_are_a_system_manager_now":
    "Ahora es administrador del sistema. Se cerró su sesión y debe iniciarla de nuevo como tal.",
  "admin.people.person.ask": "Pedir",
  "admin.people.person.asked_another_system_manager_confirms_it":
    "Solicitado. Otro administrador del sistema lo confirma desde esta página en un plazo de siete días.",
  "admin.people.person.they_stop_being_a_system_manager":
    "que deje de ser administrador del sistema (conserva su cuenta y sus roles)",
  "admin.people.person.their_account_is_disabled_and_they":
    "desactivar su cuenta (y que deje de ser administrador del sistema)",
  "admin.people.person.disable_the_account_2": "Desactivar la cuenta",
  "admin.people.person.enable_the_account_2": "Activar la cuenta",
  "admin.people.person.the_account_is_disabled_and_signed":
    "La cuenta está desactivada y se cerraron todas sus sesiones.",
  "admin.people.person.the_account_is_enabled_they_sign":
    "La cuenta está activada. La persona debe iniciar sesión de nuevo.",
  "admin.people.person.you_can_t_make_that_change": "No puede hacer ese cambio.",
  "admin.people.person.that_person_or_role_isn_t":
    "Esa persona o rol ya no existe. Vuelva a cargar la página.",
  "admin.people.person.this_is_the_last_active_system":
    "Este es el último administrador del sistema activo, así que la cuenta sigue activada.",
  "admin.people.person.that_has_been_asked_for_already":
    "Eso ya se pidió: espera a otro administrador del sistema.",
  "admin.people.person.that_request_was_confirmed_cancelled_or":
    "Esa solicitud ya se confirmó, se canceló o tiene más de una semana. Vuelva a cargar la página.",
  "admin.people.person.another_system_manager_must_confirm_disabling":
    "Otro administrador del sistema debe confirmar la desactivación de un administrador del sistema.",
  "admin.people.person.the_first_account_is_always_a":
    "La primera cuenta siempre es de un administrador del sistema.",
  "admin.people.person.they_already_have_that_role_there": "Ya tiene ese rol ahí.",
  "admin.people.person.that_code_isn_t_right_use":
    "Ese código no es correcto. Use un código nuevo de su aplicación o un código de recuperación.",
  "admin.people.person.the_email_couldn_t_be_sent":
    "No se pudo enviar el correo. Intente de nuevo.",
  "admin.people.person.oculus_can_t_send_email_yet":
    "Oculus todavía no puede enviar correos, así que esto no se puede hacer.",
  "admin.people.person.the_account_is_disabled_enable_it":
    "La cuenta está desactivada. Actívela primero.",
  "admin.people.person.check_the_form_and_try_again": "Revise el formulario e intente de nuevo.",
  "admin.people.reauth.and_a_code": " y un código",
  "admin.people.audit.provider_untied": "Desvinculó la cuenta de organización de",
  "admin.people.reauth.tab_blocked":
    "Su navegador bloqueó la pestaña nueva. Permítala para este sitio o use su contraseña.",
  "admin.people.reauth.provider_not_confirmed":
    "Oculus no ha detectado un nuevo inicio de sesión con {label} en los últimos 5 minutos. Inténtelo de nuevo o use su contraseña.",
  "admin.people.reauth.we_sent_a_code_to_sent":
    "Enviamos un código a {sentTo}. Funciona durante 10 minutos.",
  "admin.people.reauth.your_account_uses_an_authenticator_app":
    "Su cuenta usa una aplicación de autenticación: escriba el código que muestra.",
  "admin.people.reauth.oculus_can_t_send_email_here":
    "Oculus no puede enviar correos aquí: use su aplicación de autenticación o un código de recuperación.",
  "admin.people.reauth.that_password_or_code_isn_t": "Esa contraseña o ese código no es correcto.",
  "admin.people.reauth.enter_a_code_too_from_your":
    "Ingrese también un código: de su aplicación o correo, o un código de recuperación.",
  "admin.people.reauth.what_enter_your_password_what2_again":
    "{what}, ingrese de nuevo su contraseña{what2}.",
  "admin.people.shared.every_site": "todos los sitios",
  "admin.people.shared.a_site_you_can_t_open": "un sitio que usted no puede abrir",
  "admin.people.shared.one_collection": "una colección",
  "admin.people.shared.role_on_site_scope": "{role} en {site}{scope}",
  "admin.readingroom.reading_room.you_may_not_see_researchers_here":
    "No puede ver a los investigadores aquí: se necesita el permiso de investigadores.",
  "admin.readingroom.reading_room.email": "Correo electrónico",
  "admin.readingroom.reading_room.phone": "Teléfono",
  "admin.readingroom.reading_room.topic_of_research": "Tema de investigación",
  "admin.readingroom.reading_room.reading_room_rules_agreed_on":
    "Aceptó las reglas de la sala de lectura el",
  "admin.readingroom.reading_room.a_day_such_as_2026_12": "Un día, como 2026-12-08.",
  "admin.readingroom.reading_room.not_recorded": "No registrado",
  "admin.readingroom.reading_room.signed": "Firmado",
  "admin.readingroom.reading_room.ticked_on_a_form": "Marcado en un formulario",
  "admin.readingroom.reading_room.photo_id_was_checked_never_write":
    "Se revisó una identificación con foto (nunca anote aquí su número)",
  "admin.readingroom.reading_room.delete": "Eliminar",
  "admin.readingroom.reading_room.requested": "Solicitado",
  "admin.readingroom.reading_room.out": "Afuera",
  "admin.readingroom.reading_room.returned": "Devuelto",
  "admin.readingroom.reading_room.cancelled": "Cancelado",
  "admin.readingroom.reading_room.this_request": "esta solicitud",
  "admin.readingroom.reading_room.asked_requested_on": "Pedido {requestedOn}",
  "admin.readingroom.reading_room.out_out_at": "Entregado {outAt}",
  "admin.readingroom.reading_room.check_out": "Entregar",
  "admin.readingroom.reading_room.check_in": "Recibir de vuelta",
  "admin.readingroom.reading_room.cancel": "Cancelar",
  "admin.readingroom.reading_room.out_now_closing_time_list":
    "Afuera ahora (lista para la hora de cierre)",
  "admin.readingroom.reading_room.requested_not_yet_out": "Solicitado, aún sin entregar",
  "admin.readingroom.reading_room.everything": "Todo",
  "admin.people.audit.track_asked_add":
    "Agregó {track} a una grabación de {record}, retenido hasta su aprobación",
  "admin.people.audit.track_asked_replace":
    "Cambió {track} de una grabación de {record}, retenido hasta su aprobación",
  "admin.people.audit.track_asked_remove":
    "Pidió quitar {track} de una grabación de {record}, retenido hasta su aprobación",
  "admin.people.audit.track_approved": "Aprobó el cambio de {track} de una grabación de {record}",
  "admin.people.audit.track_rejected": "Rechazó el cambio de {track} de una grabación de {record}",
  "admin.people.audit.track_withdrawn": "Retiró el cambio de {track} de una grabación de {record}",
  "admin.people.audit.track_closed":
    "Cerró el cambio pendiente de {track}: la grabación se quitó de {record}",
  "admin.people.audit.saved": "Guardó",
  "admin.people.audit.deleted": "Eliminó",
  "admin.people.audit.sent_for_review": "Envió a revisión",
  "admin.people.audit.returned_to_draft": "Devolvió a borrador",
  "admin.people.audit.published": "Publicó",
  "admin.people.audit.unpublished": "Retiró de publicación",
  "admin.people.audit.invited": "Invitó a",
  "admin.people.audit.disabled_the_account_of": "Desactivó la cuenta de",
  "admin.people.audit.enabled_the_account_of": "Activó la cuenta de",
  "admin.people.audit.gave_a_role_to": "Asignó un rol a",
  "admin.people.audit.removed_a_role_from": "Quitó un rol a",
  "admin.people.audit.reset_two_step_sign_in_of": "Restableció el inicio de sesión en dos pasos de",
  "admin.people.audit.sent_a_password_reset_link_to":
    "Envió un enlace para restablecer la contraseña a",
  "admin.people.audit.signed_out_everywhere": "Cerró todas las sesiones de:",
  "admin.people.audit.made_a_system_manager": "Nombró administrador del sistema a:",
  "admin.people.audit.installed_oculus": "Instaló Oculus",
  "admin.people.audit.went_back_to_oculus": "Regresó a Oculus",
  "admin.people.audit.moved_removed_files_to_the_trash":
    "Movió a la papelera los archivos quitados:",
  "admin.people.audit.deleted_removed_files_from_the_trash":
    "Eliminó de la papelera los archivos quitados:",
  "admin.people.audit.put_files_back_from_the_trash": "Recuperó archivos de la papelera:",
  "admin.people.audit.the_identifier_type": "el tipo de identificador",
  "admin.people.audit.the_term": "el término",
  "admin.people.audit.the_site": "el sitio",
  "admin.people.audit.the_storage_levels": "los niveles de almacenamiento",
  "admin.people.audit.the_storage_location": "la ubicación de almacenamiento",
  "admin.people.audit.the_dublin_core_mapping_of_template":
    "la correspondencia Dublin Core de la plantilla",
  "admin.people.audit.the_system_settings": "la Configuración del sistema",
  "admin.people.audit.the_theme": "el tema",
  "admin.people.audit.the_theme_settings_of_the_site": "la configuración del tema del sitio",
  "admin.people.audit.the_container_profile": "el perfil de contenedor",
  "admin.people.audit.the_relationship_type": "el tipo de relación",
  "admin.people.audit.the_pack": "el paquete",
  "admin.people.audit.offered_to_share": "Ofreció compartir",
  "admin.people.audit.accepted_the_share_of": "Aceptó compartir",
  "admin.people.audit.declined_the_share_of": "Rechazó compartir",
  "admin.people.audit.withdrew_the_share_of": "Retiró el ofrecimiento de compartir",
  "admin.people.audit.removed_the_share_of": "Quitó el recurso compartido de",
  "admin.people.audit.ended_the_share_record_deleted_of":
    "Terminó de compartir (registro eliminado)",
  "admin.people.audit.ended_the_share_record_moved_of":
    "Terminó de compartir (registro trasladado)",
  "admin.people.audit.opened_to_the_public": "Abrió al público:",
  "admin.people.audit.asked_visitors_for_the_password_on":
    "Pidió a los visitantes la contraseña en",
  "admin.people.audit.closed_to_the_public": "Cerró al público:",
  "admin.people.audit.set_the_password_of": "Estableció la contraseña de",
  "admin.people.audit.removed_the_password_of": "Quitó la contraseña de",
  "admin.people.audit.typed_a_wrong_password_for": "Escribió una contraseña incorrecta para",
  "admin.people.audit.entered_the_password_of": "Ingresó la contraseña de",
  "admin.people.audit.a_deleted_record": "un registro eliminado",
  "admin.people.audit.a_file": "un archivo",
  "admin.people.audit.added_file_to_record_held_for":
    "Agregó {file} a {record}, retenido hasta su aprobación",
  "admin.people.audit.asked_to_remove_file_from_record":
    "Pidió quitar {file} de {record}, retenido hasta su aprobación",
  "admin.people.audit.approved_adding_file_to_record": "Aprobó agregar {file} a {record}",
  "admin.people.audit.approved_removing_file_from_record": "Aprobó quitar {file} de {record}",
  "admin.people.audit.rejected_adding_file_to_record": "Rechazó agregar {file} a {record}",
  "admin.people.audit.rejected_removing_file_from_record_it":
    "Rechazó quitar {file} de {record}: se queda",
  "admin.people.audit.took_back_adding_file_to_record": "Se retractó de agregar {file} a {record}",
  "admin.people.audit.took_back_removing_file_from_record":
    "Se retractó de quitar {file} de {record}",
  "admin.people.audit.addition": "incorporación",
  "admin.people.audit.removal": "eliminación",
  "admin.people.audit.closed_the_waiting_what_of_file":
    "Cerró la {what} pendiente de {file}: el registro se eliminó",
  "admin.people.audit.changed_the_held_file_file_on":
    "Cambió el archivo retenido {file} en {record}",
  "admin.people.audit.the_kind_entry_what": "{kind} «{entry}»{what}",
  "admin.people.audit.added": "Agregó",
  "admin.people.audit.changed": "Cambió",
  "admin.people.audit.installed": "Instaló",
  "admin.people.audit.installed_a_new_version_of": "Instaló una nueva versión de",
  "admin.people.audit.set": "Estableció",
  "admin.people.audit.asked_for_every_file_to_be":
    "Pidió analizar de nuevo todos los archivos en busca de virus ({n, plural, one {# archivo} other {# archivos}})",
  "admin.people.audit.and_files_number_other_what_with":
    "y {files, plural, one {# más} other {# más}} con el mismo contenido",
  "admin.people.audit.file_name_on_title_others": "«{fileName}» en {title}{others}",
  "admin.people.audit.a_deed_file": "un archivo de escritura",
  "admin.people.audit.a_site_logo": "un logotipo de sitio",
  "admin.people.audit.a_file_since_removed": "un archivo ya quitado",
  "admin.people.audit.released_file_from_quarantine_to_be":
    "Liberó {file} de la cuarentena para analizarlo de nuevo",
  "admin.people.audit.something": "algo",
  "admin.people.audit.quarantined_file_the_virus_scanner_found":
    "Puso en cuarentena {file}: el antivirus encontró {signature}",
  "admin.people.audit.the_role_entry": "el rol «{entry}»",
  "admin.people.audit.deleted_role_which_nobody_held": "Eliminó {role}, que nadie tenía",
  "admin.people.audit.n_grants_of_it":
    "{grants, plural, one {# asignación} other {# asignaciones}} de este",
  "admin.people.audit.another_role": "otro rol",
  "admin.people.audit.the_role_moved_to": "el rol {movedTo}",
  "admin.people.audit.deleted_role_moved_moved_to_what": "Eliminó {role}; pasó {moved} a {what}",
  "admin.people.audit.nobody_held_it": "nadie lo tenía",
  "admin.people.audit.held_through_n_grants":
    "asignado mediante {grants, plural, one {# asignación} other {# asignaciones}}",
  "admin.people.audit.made": "Creó",
  "admin.people.audit.sent_to_the_donor": "enviada al donante",
  "admin.people.audit.not_needed": "no se necesita",
  "admin.people.audit.an_accession": "un ingreso",
  "admin.people.audit.accession_number": "ingreso {number}",
  "admin.people.audit.signed_on_signed_on": "firmada el {signedOn}",
  "admin.people.audit.no_day_now": "ahora sin fecha",
  "admin.people.audit.changed_the_signing_day_of_the":
    "Cambió la fecha de firma de la escritura de donación de {number} ({day})",
  "admin.people.audit.it_was_from": "era {from}",
  "admin.people.audit.marked_the_deed_of_gift_for":
    "Marcó la escritura de donación de {number} como {to}{what}",
  "admin.people.audit.a_site": "un sitio",
  "admin.people.audit.none": "ninguna",
  "admin.people.audit.changed_the_rights_choices_of_site":
    "Cambió las opciones de derechos de {site}: {what} ocultas",
  "admin.people.audit.showed": "Mostró",
  "admin.people.audit.hid": "Ocultó",
  "admin.people.audit.what_powered_by_oculus_in_the":
    "{what} «Powered by Oculus» en el pie de página de {site}",
  "admin.people.audit.on": "activado",
  "admin.people.audit.off": "desactivado",
  "admin.people.audit.turned_advanced_design_what_for_site":
    "Dejó el diseño avanzado {what} en {site}",
  "admin.people.audit.set_the_public_access_of": "Estableció el acceso público de",
  "admin.people.audit.removed_a_file_from": "Quitó un archivo de",
  "admin.people.audit.attached_a_file_to": "Adjuntó un archivo a",
  "admin.people.audit.what_title_kb_kb": "{what} {title} ({kb} KB)",
  "admin.people.audit.ending_hint": "(termina en {hint})",
  "admin.people.audit.a_location": "una ubicación",
  "admin.people.audit.moved_title_to_what": "Trasladó {title} a {what}",
  "admin.people.audit.saved_number_version_version":
    "{version, plural, one {Agregó} other {Guardó}} {number} (versión {version})",
  "admin.people.audit.removed_a_deed_scan_from": "Quitó una digitalización de escritura de",
  "admin.people.audit.attached_a_deed_scan_to": "Adjuntó una digitalización de escritura a",
  "admin.people.audit.what_number_kb_kb": "{what} {number} ({kb} KB)",
  "admin.people.audit.another_site": "otro sitio",
  "admin.people.audit.with_target_site_id": "con {targetSiteId}",
  "admin.people.audit.a_shared_item": "un objeto compartido",
  "admin.people.audit.kind_n_files_mb_mb":
    "{kind} {n, plural, one {# archivo} other {# archivos}} ({mb} MB)",
  "admin.people.audit.reset_two_step_sign_in_for":
    "Restableció el inicio de sesión en dos pasos de todos porque se perdió la clave secreta: {n, plural, one {# configuración revocada} other {# configuraciones revocadas}}",
  "admin.people.audit.turned_automatic_updates_on": "Activó las actualizaciones automáticas",
  "admin.people.audit.turned_automatic_updates_off": "Desactivó las actualizaciones automáticas",
  "admin.people.audit.sent_a_test_message_from_check":
    "Envió un mensaje de prueba desde Revisar mi configuración",
  "admin.people.audit.changed_backups_the_schedule_or_a":
    "Cambió las copias de seguridad (la programación o una copia solicitada)",
  "admin.people.audit.made_a_download_link_for_a":
    "Creó un enlace de descarga para una copia de seguridad ({mb} MB)",
  "admin.people.audit.downloaded_a_backup_mb_mb": "Descargó una copia de seguridad ({mb} MB)",
  "admin.people.audit.downloaded_and_checked_oculus_version_which":
    "Descargó y verificó Oculus {version}, que cambia la base de datos: espera el comando en el servidor",
  "admin.people.audit.an_automatic_update_to_oculus_version":
    "Falló una actualización automática a Oculus {version}",
  "admin.people.audit.a_development_build": "una compilación de desarrollo",
  "admin.people.audit.label_version_from_before": "{label} {version} (desde {before})",
  "admin.people.audit.a_record": "un registro",
  "admin.people.audit.version_version": "versión {version}",
  "admin.people.audit.since_deleted": "eliminado desde entonces",
  "admin.people.audit.changed_changed_fields": "Cambios: {changedFields}",
  "admin.people.audit.reason_reason": "Motivo: {reason}",
  "admin.people.audit.changed_changes": "Cambios: {changes}",
  "admin.people.audit.it_allowed": "Permitía",
  "admin.people.audit.it_allows": "Permite",
  "admin.people.audit.track_added": "Agregó {track} a una grabación de {record}",
  "admin.people.audit.track_changed": "Cambió {track} de una grabación de {record}",
  "admin.people.audit.track_removed": "Quitó {track} de una grabación de {record}",
  "admin.people.audit.track_removed_with_file":
    "Quitó {track}, con su archivo, de una grabación de {record}",
  "admin.people.types.site_manager": "Administrador del sitio",
  "admin.people.types.cataloger": "Catalogador",
  "admin.people.types.reviewer": "Revisor",
  "admin.people.types.scanner": "Digitalizador",
  "admin.people.types.donor_relations": "Relaciones con donantes",
  "admin.people.types.see_records": "Ver registros",
  "admin.people.types.add_records": "Agregar registros",
  "admin.people.types.edit_records": "Editar registros",
  "admin.people.types.delete_records": "Eliminar registros",
  "admin.people.types.see_old_versions": "Ver versiones anteriores",
  "admin.people.types.publish": "Publicar",
  "admin.people.types.attach_scans": "Adjuntar digitalizaciones",
  "admin.people.types.see_donor_details": "Ver datos de donantes",
  "admin.people.types.edit_donor_details": "Editar datos de donantes",
  "admin.people.types.see_amounts_of_money_dues_gifts":
    "Ver montos de dinero (cuotas, donaciones, compromisos)",
  "admin.people.types.record_amounts_of_money": "Registrar montos de dinero",
  "admin.people.types.see_reading_room_researchers": "Ver investigadores de la sala de lectura",
  "admin.people.types.register_researchers_and_their_visits":
    "Inscribir investigadores y sus visitas",
  "admin.people.types.see_the_nagpra_mark_and_marked":
    "Ver la marca NAGPRA y los registros marcados",
  "admin.people.types.mark_records_as_possibly_nagpra_related":
    "Marcar registros como posiblemente relacionados con NAGPRA",
  "admin.people.types.site_settings": "Configuración del sitio",
  "admin.people.types.manage_the_site_s_people": "Administrar las personas del sitio",
  "admin.people.invite_problem.that_person_is_already_in_this":
    "Esa persona ya está en esta organización.",
  "admin.people.invite_problem.that_isn_t_an_email_address":
    "Esa no es una dirección de correo que Oculus acepte.",
  "admin.people.invite_problem.only_system_managers_can_invite_people":
    "Solo los administradores del sistema pueden invitar personas.",
  "admin.people.invite_problem.the_email_couldn_t_be_sent":
    "No se pudo enviar el correo, así que se retiró la invitación. Intente de nuevo.",
  "admin.people.invite_problem.oculus_can_t_send_email_yet":
    "Oculus todavía no puede enviar correos, así que no se puede invitar a nadie.",
  "admin.people.invite_problem.a_newer_invitation_to_that_address":
    "Mientras tanto se envió una invitación más reciente a esa dirección; esa funciona.",
  "admin.people.audit.key.sync_key_made": "Creó una clave de sincronización",
  "admin.people.audit.key.sync_key_revoked": "Revocó una clave de sincronización",
  "admin.people.audit.key.api_key_made": "Creó una clave de API",
  "admin.people.audit.key.api_key_revoked": "Revocó una clave de API",
  "admin.people.audit.named_key.sync_key_made": "Creó la clave de sincronización «{name}»",
  "admin.people.audit.named_key.sync_key_revoked": "Revocó la clave de sincronización «{name}»",
  "admin.people.audit.named_key.api_key_made": "Creó la clave de API «{name}»",
  "admin.people.audit.named_key.api_key_revoked": "Revocó la clave de API «{name}»",
  "admin.accessions.accession_form.no_such_accession": "No existe ese ingreso",
  "admin.accessions.accession_form.accession": "Ingreso",
  "admin.accessions.accession_form.there_is_no_such_accession":
    "No hay ningún ingreso así que usted pueda ver aquí.",
  "admin.accessions.accession_form.loading": "Cargando…",
  "admin.accessions.accession_form.log_the_arrival_as_a":
    "Registre la llegada como un todo: una caja de materiales donados es un solo ingreso. Los objetos que contiene se catalogan después.",
  "admin.accessions.accession_form.deed_of_gift_and_files": "Escritura de donación y archivos",
  "admin.accessions.accession_form.thank_you_letter": "Carta de agradecimiento",
  "admin.accessions.accession_form.someone_else_changed_this_accession":
    "Otra persona cambió este ingreso desde que usted lo abrió. No se sobrescribió nada y sus cambios aquí no están guardados.",
  "admin.accessions.accession_form.reload_the_latest_version": "Cargar la versión más reciente",
  "admin.accessions.accession_form.keep_my_changes_on_screen": "Conservar mis cambios en pantalla",
  "admin.accessions.accession_form.reloading_discards_your_changes_to":
    "Al volver a cargar se descartan sus cambios. Para conservarlos, primero cópielos, vuelva a cargar y hágalos de nuevo.",
  "admin.accessions.accession_form.not_saved_fix_these_problems":
    "No se guardó: corrija estos problemas.",
  "admin.accessions.accession_form.problems": "Problemas",
  "admin.accessions.accession_form.donor": "Donante",
  "admin.accessions.accession_form.someone_who_has_given_before": "Alguien que ya ha donado antes",
  "admin.accessions.accession_form.find_the_donor_in_the": "Buscar al donante en el catálogo",
  "admin.accessions.accession_form.donor_s_name_required": "Nombre del donante (obligatorio)",
  "admin.accessions.accession_form.donor_s_agent_record_id":
    "ID del registro de agente del donante (obligatorio)",
  "admin.accessions.accession_form.the_donor_vendor_or_transferring":
    "El registro del donante, vendedor o entidad que transfiere, en Autoridades.",
  "admin.accessions.accession_form.when_and_how": "Cuándo y cómo",
  "admin.accessions.accession_form.accession_number_required": "Número de ingreso (obligatorio)",
  "admin.accessions.accession_form.number_type": "Tipo de número",
  "admin.accessions.accession_form.the_identifier_type_s_key":
    "La clave del tipo de identificador, como accession_number.",
  "admin.accessions.accession_form.date_received_required": "Fecha de recepción (obligatoria)",
  "admin.accessions.accession_form.how_it_was_acquired": "Cómo se adquirió",
  "admin.accessions.accession_form.materials": "Materiales",
  "admin.accessions.accession_form.description_of_the_materials_required":
    "Descripción de los materiales (obligatoria)",
  "admin.accessions.accession_form.describe_the_whole_group_as":
    "Describa el grupo completo tal como llegó.",
  "admin.accessions.accession_form.restrictions": "Restricciones",
  "admin.accessions.accession_form.access_restriction": "Restricción de acceso",
  "admin.accessions.accession_form.holds_the_records_back_from":
    "Retiene los registros fuera del sitio público mientras esté vigente.",
  "admin.accessions.accession_form.closed_until_required": "Cerrado hasta (obligatorio)",
  "admin.accessions.accession_form.notes_about_restrictions": "Notas sobre las restricciones",
  "admin.accessions.accession_form.what_the_donor_asked_for":
    "Lo que pidió el donante, en sus palabras. Las notas no retienen nada.",
  "admin.accessions.accession_form.deed_of_gift": "Escritura de donación",
  "admin.accessions.accession_form.deed_status": "Estado de la escritura",
  "admin.accessions.accession_form.a_missing_or_unsigned_deed":
    "Si la escritura falta o no está firmada, los registros quedan retenidos fuera del sitio público.",
  "admin.accessions.accession_form.signed_on": "Firmada el",
  "admin.accessions.accession_form.records_cataloged_from_it":
    "Registros catalogados a partir de él",
  "admin.accessions.accession_form.the_objects_archival_units_and":
    "Los objetos, unidades archivísticas y activos digitales catalogados a partir de este ingreso, por sus ID de registro.",
  "admin.accessions.accession_form.find_a_record_cataloged_from":
    "Buscar un registro catalogado a partir de él",
  "admin.accessions.accession_form.add_a_record_by_its": "Agregar un registro por su ID",
  "admin.accessions.accession_form.staff_note": "Nota del personal",
  "admin.accessions.accession_form.note": "Nota",
  "admin.accessions.accession_form.accessions_and_donors_are_staff":
    "Los ingresos y los donantes son solo para el personal: nada de esto es público jamás.",
  "admin.accessions.accession_form.save_accession": "Guardar ingreso",
  "admin.accessions.accession_form.save_changes": "Guardar cambios",
  "admin.accessions.accession_form.leave_without_saving": "¿Salir sin guardar?",
  "admin.accessions.accession_form.you_have_changes_to_this":
    "Tiene cambios en este ingreso que no están guardados.",
  "admin.accessions.accession_form.a_day_written_yyyy_mm_dd":
    "Un día escrito como YYYY-MM-DD, como 2026-11-30.",
  "admin.accessions.accession_form.not_saved_your_role_doesn_t":
    "No se guardó: su rol no incluye cambiar ingresos (Relaciones con donantes sí).",
  "admin.accessions.accession_form.not_saved_this_accession_can_t":
    "No se guardó: ya no se encuentra este ingreso.",
  "admin.accessions.accession_form.not_saved_something_it_names_was":
    "No se guardó: mientras tanto se cambió o se quitó algo que menciona. Revise el donante y los registros e intente de nuevo.",
  "admin.accessions.accession_form.not_saved_problem": "No se guardó. {problem}",
  "admin.accessions.accession_form.accessions": "Ingresos",
  "admin.accessions.accession_form.the_accession_is_logged": "El ingreso quedó registrado.",
  "admin.accessions.accession_form.saved": "Guardado.",
  "admin.accessions.accession_form.it_couldn_t_be_reloaded_problem":
    "No se pudo volver a cargar. {problem}",
  "admin.accessions.accession_form.showing_the_latest_saved_version_your":
    "Se muestra la versión guardada más reciente. Sus cambios se descartaron.",
  "admin.accessions.accession_form.log_an_accession": "Registrar un ingreso",
  "admin.accessions.accession_form.accession_number": "Ingreso {number}",
  "admin.accessions.accession_form.source_agent_version_version":
    "{sourceAgent} · Versión {version}",
  "admin.accessions.accession_form.choose_one_or_fill_in_below": "Elija uno o complete abajo",
  "admin.accessions.accession_form.choose": "Elegir",
  "admin.accessions.accession_form.none": "Ninguna",
  "admin.accessions.accession_form.closed_until_a_date": "Cerrado hasta una fecha",
  "admin.accessions.accession_form.staff_and_researchers_only": "Solo personal e investigadores",
  "admin.accessions.accession_form.nothing_from_this_accession_will_be":
    "Nada de este ingreso se publicará antes de esa fecha. {DAY_HELP}",
  "admin.accessions.accession_form.if_known_day_help": "Si se conoce. {DAY_HELP}",
  "admin.accessions.accession_form.record_n_id": "ID del registro {n}",
  "admin.accessions.accession_form.record_n_name": "Nombre del registro {n}",
  "admin.accessions.accession_form.remove_record_n": "Quitar el registro {n}",
  "admin.accessions.accession_form.add": "Agregar",
  "admin.accessions.accession_form.leave_and_discard_my_changes": "Salir y descartar mis cambios",
  "admin.accessions.accession_form.stay_on_this_accession": "Seguir en este ingreso",
  "admin.accessions.accession_list.show_more_accessions": "Mostrar más ingresos",
  "admin.accessions.accession_list.accessions": "Ingresos",
  "admin.accessions.accession_list.log_new_arrivals_here_first":
    "Registre aquí primero lo que llega: una caja de materiales donados es un solo ingreso, antes de catalogar cada objeto que contiene. Así se mantiene la cadena de custodia desde el donante hasta el estante.",
  "admin.accessions.accession_list.print_accession_register": "Imprimir el libro de ingresos",
  "admin.accessions.accession_list.log_an_accession": "Registrar un ingreso",
  "admin.accessions.accession_list.filter_accessions": "Filtrar ingresos",
  "admin.accessions.accession_list.number_donor_or_materials": "Número, donante o materiales",
  "admin.accessions.accession_list.deed_of_gift": "Escritura de donación",
  "admin.accessions.accession_list.how_it_was_acquired": "Cómo se adquirió",
  "admin.accessions.accession_list.clear_filters": "Borrar filtros",
  "admin.accessions.accession_list.show_more_to_look_through":
    " Muestre más para buscar también entre los anteriores.",
  "admin.accessions.accession_list.loading": "Cargando…",
  "admin.accessions.accession_list.no_accessions_yet": "Todavía no hay ingresos.",
  "admin.accessions.accession_list.no_accessions_loaded_match_these":
    "Ninguno de los ingresos cargados coincide con estos filtros.",
  "admin.accessions.accession_list.accessions_newest_first": "Ingresos, los más recientes primero",
  "admin.accessions.accession_list.accession": "Ingreso",
  "admin.accessions.accession_list.donor_or_source": "Donante o fuente",
  "admin.accessions.accession_list.received": "Recibido",
  "admin.accessions.accession_list.materials": "Materiales",
  "admin.accessions.accession_list.only_people_with_the_donor_relations":
    "Solo las personas con el rol de Relaciones con donantes pueden ver ingresos y donantes.",
  "admin.accessions.accession_list.any": "Cualquiera",
  "admin.accessions.accession_list.rows_number_of_the_loaded_number":
    "Coinciden {rows, number} de los {loaded, number} ingresos cargados.",
  "admin.accessions.catalog_picker.search": "Buscar",
  "admin.accessions.deeds.deeds_of_gift": "Escrituras de donación",
  "admin.accessions.deeds.the_legal_record_that_a":
    "El registro legal de que un donante entregó los materiales. Adjunte la copia firmada al ingreso cuando regrese.",
  "admin.accessions.deeds.log_an_accession": "Registrar un ingreso",
  "admin.accessions.deeds.loading": "Cargando…",
  "admin.accessions.deeds.no_accessions_yet": "Todavía no hay ingresos.",
  "admin.accessions.deeds.deeds_those_still_waiting_first": "Escrituras, primero las pendientes",
  "admin.accessions.deeds.accession": "Ingreso",
  "admin.accessions.deeds.donor": "Donante",
  "admin.accessions.deeds.deed_status": "Estado de la escritura",
  "admin.accessions.deeds.signed_on": "Firmada el",
  "admin.accessions.deeds.mark": "Marcar",
  "admin.accessions.deeds.no_such_accession": "No existe ese ingreso",
  "admin.accessions.deeds.deed_of_gift": "Escritura de donación",
  "admin.accessions.deeds.there_is_no_such_accession":
    "No hay ningún ingreso así que usted pueda ver aquí.",
  "admin.accessions.deeds.change_the_deed_status": "Cambiar el estado de la escritura",
  "admin.accessions.deeds.until_the_deed_is_signed":
    "Mientras no se firme la escritura, los registros catalogados a partir de este ingreso quedan retenidos fuera del sitio público.",
  "admin.accessions.deeds.history_of_the_deed": "Historial de la escritura",
  "admin.accessions.deeds.loading_the_history": "Cargando el historial…",
  "admin.accessions.deeds.no_changes_recorded": "No hay cambios registrados.",
  "admin.accessions.deeds.n_accessions_are_missing_a_signed":
    "{count, plural, one {A # ingreso le falta una escritura firmada.} other {A # ingresos les falta una escritura firmada.}} Mientras no se archive una, sus objetos se pueden catalogar, pero quedan retenidos fuera del sitio público.",
  "admin.accessions.deeds.deed_of_gift_for_number": "Escritura de donación de {number}",
  "admin.accessions.deeds.signed_on_deed_signed_on": "Firmada el {deedSignedOn}",
  "admin.accessions.deeds.the_history_couldn_t_be_loaded":
    "No se pudo cargar el historial. {problem}",
  "admin.accessions.deeds.logged_as_to_status": "Registrada como {toStatus}",
  "admin.accessions.deeds.signed_on_signed_on": "(firmada el {signedOn})",
  "admin.accessions.deeds.what_what2_by_recorded_by_name":
    "{what}{what2}, por {recordedByName}, {recordedAt}",
  "admin.accessions.deed_scans.name": "Nombre",
  "admin.accessions.deed_scans.size": "Tamaño",
  "admin.accessions.deed_scans.type": "Tipo",
  "admin.accessions.deed_scans.added": "Agregado",
  "admin.accessions.deed_scans.virus_scan": "Análisis antivirus",
  "admin.accessions.deed_scans.actions": "Acciones",
  "admin.accessions.deed_scans.signed_deed_and_other_papers": "Escritura firmada y otros papeles",
  "admin.accessions.deed_scans.the_scanned_deed_extra_pages":
    "La escritura digitalizada, páginas adicionales o cartas que se guardan con este ingreso. La digitalización es opcional. Solo para el personal: estos archivos nunca se muestran en los sitios públicos.",
  "admin.accessions.deed_scans.add_files": "Agregar archivos",
  "admin.accessions.deed_scans.cancel_upload": "Cancelar la subida",
  "admin.accessions.deed_scans.it_is_taken_off_this":
    "Se quita de este ingreso. El estado de la escritura no cambia. Su copia en el servidor se elimina cuando nada la usa.",
  "admin.accessions.deed_scans.loading_the_files": "Cargando los archivos…",
  "admin.accessions.deed_scans.no_files_yet": "Todavía no hay archivos.",
  "admin.accessions.deed_scans.these_files_have_not_been":
    "Estos archivos no se han analizado en busca de virus: este servidor no tiene un antivirus configurado. Ábralos solo si confía en su procedencia.",
  "admin.accessions.deed_scans.deed_of_gift": "Escritura de donación",
  "admin.accessions.deed_scans.no_accession_names_this_record":
    "Ningún ingreso menciona este registro, así que aquí no hay escritura de donación para él.",
  "admin.accessions.deed_scans.no_deed_status_is_recorded":
    "No hay ningún estado de escritura registrado. ",
  "admin.accessions.deed_scans.open_the_accession_s_deed": "Abrir la escritura del ingreso",
  "admin.accessions.deed_scans.staff_only_never_shown_on":
    "Solo para el personal: nunca se muestra en los sitios públicos.",
  "admin.accessions.deed_scans.no_scan_of_the_deed":
    "No se guarda ninguna digitalización de la escritura.",
  "admin.accessions.deed_scans.quarantined_can_t_be_downloaded":
    "En cuarentena: no se puede descargar",
  "admin.accessions.deed_scans.download_once_a_scan_succeeds":
    "Se puede descargar cuando un análisis tenga éxito",
  "admin.accessions.deed_scans.download_once_the_scan_is_done":
    "Se puede descargar cuando termine el análisis",
  "admin.accessions.deed_scans.it_couldn_t_be_uploaded_try": "No se pudo subir. Intente de nuevo.",
  "admin.accessions.deed_scans.it_is_larger_than_this_server":
    "Es más grande de lo que admite este servidor.",
  "admin.accessions.deed_scans.it_is_larger_than_the_virus":
    "Es más grande de lo que acepta el antivirus.",
  "admin.accessions.deed_scans.your_organization_has_used_all_its":
    "Su organización ya usó todo su espacio para archivos.",
  "admin.accessions.deed_scans.the_server_is_running_out_of":
    "El servidor se está quedando sin espacio en disco. Pregunte a quien administra Oculus.",
  "admin.accessions.deed_scans.the_file_is_empty": "El archivo está vacío.",
  "admin.accessions.deed_scans.its_name_can_t_be_kept":
    "No se puede conservar su nombre: cámbielo e intente de nuevo.",
  "admin.accessions.deed_scans.this_accession_already_has_as_many":
    "Este ingreso ya tiene el máximo de archivos que puede conservar.",
  "admin.accessions.deed_scans.your_role_doesn_t_include_adding":
    "Su rol no incluye agregar archivos a los ingresos.",
  "admin.accessions.deed_scans.this_server_isn_t_set_up":
    "Este servidor no está configurado para conservar archivos.",
  "admin.accessions.deed_scans.download_name": "Descargar {name}",
  "admin.accessions.deed_scans.view_name_opens_in_a_new":
    "Ver {name} (se abre en una pestaña nueva)",
  "admin.accessions.deed_scans.remove_name": "Quitar {name}",
  "admin.accessions.deed_scans.file_it_is_larger_than_this":
    "{file}: es más grande de lo que admite este servidor ({max}).",
  "admin.accessions.deed_scans.file_the_file_is_empty": "{file}: el archivo está vacío.",
  "admin.accessions.deed_scans.uploading_file": "Subiendo {file}…",
  "admin.accessions.deed_scans.file_cancelled": "{file}: cancelado.",
  "admin.accessions.deed_scans.added_added": "Se agregó {added}.",
  "admin.accessions.deed_scans.not_added_problem": "No se agregó: {problem}",
  "admin.accessions.deed_scans.removed_file": "Se quitó {file}.",
  "admin.accessions.deed_scans.your_role_doesn_t_include_removing":
    "Su rol no incluye quitar archivos de los ingresos.",
  "admin.accessions.deed_scans.file_wasn_t_removed_what": "No se quitó {file}. {what}",
  "admin.accessions.deed_scans.this_file": "este archivo",
  "admin.accessions.deed_scans.remove_removing": "¿Quitar {removing}?",
  "admin.accessions.deed_scans.remove_the_file": "Quitar el archivo",
  "admin.accessions.deed_scans.the_files_couldn_t_be_loaded":
    "No se pudieron cargar los archivos. {problem}",
  "admin.accessions.deed_scans.files_on_this_accession": "Archivos de este ingreso",
  "admin.accessions.deed_scans.signed_on_signed_on": "Firmada el {signedOn}.",
  "admin.accessions.deed_scans.files_kept_with_the_accession":
    "Archivos que se guardan con el ingreso",
  "admin.accessions.donor_links.donor_links": "Enlaces para donantes",
  "admin.accessions.donor_links.send_one_donor_a_link":
    "Envíe a un donante un enlace para llenar y firmar en línea una escritura de donación, o ábralo en una tableta para un donante que esté presente. Cada enlace funciona una sola vez y vence.",
  "admin.accessions.donor_links.make_a_link": "Crear un enlace",
  "admin.accessions.donor_links.there_is_no_approved_deed":
    "Todavía no hay un formulario de escritura de donación aprobado. Primero apruebe uno en Plantillas de escritura.",
  "admin.accessions.donor_links.site": "Sitio",
  "admin.accessions.donor_links.deed_of_gift_form": "Formulario de escritura de donación",
  "admin.accessions.donor_links.days_it_stays_open": "Días que permanece abierto",
  "admin.accessions.donor_links.note_for_staff_optional": "Nota para el personal (opcional)",
  "admin.accessions.donor_links.who_it_is_for_for":
    "Para quién es, por ejemplo. Los donantes nunca la ven.",
  "admin.accessions.donor_links.email_it_to_the_donor": "Enviarlo por correo al donante (opcional)",
  "admin.accessions.donor_links.leave_empty_to_copy_the":
    "Déjelo vacío para copiar el enlace o usarlo en una tableta.",
  "admin.accessions.donor_links.make_the_link": "Crear el enlace",
  "admin.accessions.donor_links.the_link_was_made_and":
    "Se creó el enlace y se envió por correo al donante.",
  "admin.accessions.donor_links.the_link_was_made_this":
    "Se creó el enlace. Esta es la única vez que se muestra su dirección: cópiela ahora.",
  "admin.accessions.donor_links.copied": "Copiado",
  "admin.accessions.donor_links.copy_the_link": "Copiar el enlace",
  "admin.accessions.donor_links.open_on_this_tablet": "Abrir en esta tableta",
  "admin.accessions.donor_links.this_site_has_no_public":
    "Este sitio todavía no tiene una dirección pública establecida aquí, así que solo se muestra la ruta. Pida a su administrador que agregue la dirección pública del sitio.",
  "admin.accessions.donor_links.tablet_mode_after_the_donor":
    "Modo tableta: después de que el donante envía el formulario, la tableta muestra una página que pide que la devuelva, sin nada de lo que escribió.",
  "admin.accessions.donor_links.no_links_yet": "Todavía no hay enlaces.",
  "admin.accessions.donor_links.made": "Creado",
  "admin.accessions.donor_links.form": "Formulario",
  "admin.accessions.donor_links.note": "Nota",
  "admin.accessions.donor_links.expires": "Vence",
  "admin.accessions.donor_links.state": "Estado",
  "admin.accessions.donor_links.action": "Acción",
  "admin.accessions.donor_links.its_accession": "Abrir su ingreso",
  "admin.accessions.donor_links.opened_on": "Abierto {day}",
  "admin.accessions.donor_links.withdraw": "Retirar",
  "admin.accessions.donor_links.signed": "Firmado",
  "admin.accessions.donor_links.withdrawn": "Retirado",
  "admin.accessions.donor_links.expired": "Vencido",
  "admin.accessions.donor_links.open": "Abierto",
  "admin.accessions.donor_links.email_isn_t_set_up_for":
    "El correo electrónico no está configurado en Oculus, así que no se puede enviar el enlace por correo. Cópielo y envíelo usted.",
  "admin.accessions.donor_links.this_site_has_no_public_address":
    "Este sitio todavía no tiene una dirección pública aquí, así que no se puede enviar el enlace por correo. Cópielo.",
  "admin.accessions.donor_links.the_email_couldn_t_be_handed":
    "No se pudo entregar el correo al servidor de correo, así que se retiró el enlace. Intente de nuevo en un momento.",
  "admin.accessions.donor_links.this_link_was_already_signed_or":
    "Este enlace ya se firmó o se retiró.",
  "admin.accessions.donor_links.deed_of_gift_form_2": "[formulario de escritura de donación]",
  "admin.accessions.donor_links.site_unknown": "[sitio]",
  "admin.accessions.donor_links.n_links": "{count, plural, one {# enlace} other {# enlaces}}",
  "admin.accessions.donor_nav.donor_relations": "Relaciones con donantes",
  "admin.accessions.donor_nav.accessions": "Ingresos",
  "admin.accessions.donor_nav.intake": "Recepción",
  "admin.accessions.donor_nav.object_exit": "Salida de objetos",
  "admin.accessions.donor_nav.deeds": "Escrituras",
  "admin.accessions.donor_nav.donors": "Donantes",
  "admin.accessions.donor_nav.donor_links": "Enlaces para donantes",
  "admin.accessions.donor_nav.signed_forms": "Formularios firmados",
  "admin.accessions.donors.donors": "Donantes",
  "admin.accessions.donors.the_people_and_organizations_who":
    "Las personas y organizaciones que han donado materiales, con todos los ingresos que hicieron.",
  "admin.accessions.donors.giving_setup_and_totals": "Configuración y totales de donaciones",
  "admin.accessions.donors.loading": "Cargando…",
  "admin.accessions.donors.no_donors_yet_they_appear":
    "Todavía no hay donantes: aparecen aquí cuando un ingreso los menciona.",
  "admin.accessions.donors.donors_latest_gift_first": "Donantes, primero la donación más reciente",
  "admin.accessions.donors.donor": "Donante",
  "admin.accessions.donors.accessions": "Ingresos",
  "admin.accessions.donors.last_gift": "Última donación",
  "admin.accessions.donors.contact_details": "Datos de contacto",
  "admin.accessions.donors.none_yet": "Ninguno todavía",
  "admin.accessions.donors.saved": "Guardado",
  "admin.accessions.donors.none": "Ninguno",
  "admin.accessions.donors.this_organization_has_more_accessions":
    "Esta organización tiene más ingresos de los que una lista puede reunir: puede que aquí falten los donantes más antiguos. Búsquelos desde sus ingresos.",
  "admin.accessions.donors.no_contact_details_are_saved":
    "Todavía no hay datos de contacto guardados para este donante.",
  "admin.accessions.donors.email": "Correo electrónico",
  "admin.accessions.donors.phone": "Teléfono",
  "admin.accessions.donors.address": "Dirección",
  "admin.accessions.donors.note": "Nota",
  "admin.accessions.donors.save_contact_details": "Guardar datos de contacto",
  "admin.accessions.donors.remove_contact_details": "Quitar datos de contacto",
  "admin.accessions.donors.remove_these_contact_details": "¿Quitar estos datos de contacto?",
  "admin.accessions.donors.oculus_forgets_them_the_donor":
    "Oculus los olvida. El donante y sus ingresos se conservan.",
  "admin.accessions.donors.contact_details_are_visible_to_staff":
    "Los datos de contacto solo son visibles para el personal con el rol de Relaciones con donantes.",
  "admin.accessions.donors.someone_else_changed_these_contact_details":
    "Otra persona cambió estos datos de contacto desde que usted los abrió. No se sobrescribió nada. Vuelva a cargar la página para ver los suyos.",
  "admin.accessions.donors.not_what_your_role_doesn_t":
    "No {what}: su rol no incluye cambiar donantes.",
  "admin.accessions.donors.not_what_found": "No {what}: {found}",
  "admin.accessions.donors.not_what_problem": "No {what}. {problem}",
  "admin.accessions.donors.the_contact_details_are_saved": "Los datos de contacto se guardaron.",
  "admin.accessions.donors.the_contact_details_are_removed": "Los datos de contacto se quitaron.",
  "admin.accessions.donors.remove_the_contact_details": "Quitar los datos de contacto",
  "admin.accessions.donors.thank_you_letter_for_number": "Carta de agradecimiento de {number}",
  "admin.accessions.generate_deed.generate_a_deed": "Generar una escritura",
  "admin.accessions.generate_deed.loading_the_deed_templates":
    "Cargando las plantillas de escritura…",
  "admin.accessions.generate_deed.there_is_no_approved_deed":
    "Todavía no hay una plantilla de escritura de donación aprobada. Primero apruebe una en Plantillas de escritura.",
  "admin.accessions.generate_deed.deed_template": "Plantilla de escritura",
  "admin.accessions.generate_deed.oculus_couldn_t_check_whether":
    "Oculus no pudo comprobar si este formulario en papel imprime todas las letras. Revise el formulario descargado antes de que se firme.",
  "admin.accessions.generate_deed.download_the_paper_form_pdf":
    "Descargar el formulario en papel (PDF)",
  "admin.accessions.generate_deed.preparing_the_paper_form": "Preparando el formulario en papel…",
  "admin.accessions.generate_deed.or_a_link_to_sign": "O un enlace para firmar en línea",
  "admin.accessions.generate_deed.site_the_form_opens_on": "Sitio en el que se abre el formulario",
  "admin.accessions.generate_deed.days_it_stays_open": "Días que permanece abierto",
  "admin.accessions.generate_deed.email_it_to_the_donor":
    "Enviarlo por correo al donante (opcional)",
  "admin.accessions.generate_deed.make_a_donor_link": "Crear un enlace para el donante",
  "admin.accessions.generate_deed.the_link_was_made_and":
    "Se creó el enlace y se envió por correo al donante. Marque abajo la escritura como enviada.",
  "admin.accessions.generate_deed.the_link_was_made_this":
    "Se creó el enlace. Esta es la única vez que se muestra su dirección: cópiela ahora.",
  "admin.accessions.generate_deed.copied": "Copiado",
  "admin.accessions.generate_deed.copy_the_link": "Copiar el enlace",
  "admin.accessions.generate_deed.open_on_this_tablet": "Abrir en esta tableta",
  "admin.accessions.generate_deed.this_site_has_no_public":
    "Este sitio todavía no tiene una dirección pública establecida aquí, así que solo se muestra la ruta. Pida a su administrador que agregue la dirección pública del sitio.",
  "admin.accessions.generate_deed.mark_the_deed": "Marcar la escritura",
  "admin.accessions.generate_deed.mark_as_sent": "Marcar como enviada",
  "admin.accessions.generate_deed.once_the_donor_has_the":
    "Cuando el donante ya tenga el enlace o el formulario en papel.",
  "admin.accessions.generate_deed.signed_on": "Firmada el",
  "admin.accessions.generate_deed.the_day_the_donor_signed":
    "El día en que firmó el donante. Déjelo vacío si no lo sabe.",
  "admin.accessions.generate_deed.mark_as_signed": "Marcar como firmada",
  "admin.accessions.generate_deed.the_signing_day_can_t":
    "La fecha de firma no puede ser posterior a hoy.",
  "admin.accessions.generate_deed.the_first_20_found": "(los primeros 20 encontrados)",
  "admin.accessions.generate_deed.this_paper_form_isn_t_faithful":
    "Este formulario en papel no es fiel: su fuente ({fontName}) no puede imprimir {replaced, plural, one {# carácter} other {# caracteres}}, que aparecen como «?»: {listed}{more}. Escríbalos a mano antes de que se firme, o envíe en su lugar un enlace para el donante.",
  "admin.accessions.generate_deed.this_template_is_no_longer_approved":
    "Esta plantilla ya no está aprobada, así que no se puede imprimir su formulario en papel. Vuelva a cargar la página y elija otra.",
  "admin.accessions.generate_deed.this_template_or_accession_isn_t":
    "Esta plantilla o este ingreso ya no existe aquí. Vuelva a cargar la página e intente de nuevo.",
  "admin.accessions.generate_deed.you_no_longer_have_donor_access":
    "Ya no tiene acceso a donantes, así que no se puede descargar el formulario en papel. Pregunte a su administrador.",
  "admin.accessions.generate_deed.the_paper_form_couldn_t_be":
    "No se pudo descargar el formulario en papel. {problem}",
  "admin.accessions.generate_deed.the_deed_templates_couldn_t_be":
    "No se pudieron cargar las plantillas de escritura. {problem}",
  "admin.accessions.generate_deed.send_source_agent_a_link_to":
    "Envíe a {sourceAgent} un enlace para firmar en línea, ábralo aquí en una tableta o imprima el formulario en papel. El nombre del donante, el día en que llegaron los materiales y lo que llegó se completan con los datos de este ingreso; los datos de contacto nunca.",
  "admin.accessions.generate_deed.leave_empty_to_copy_the_link":
    "Déjelo vacío para copiar el enlace o usarlo en una tableta. Su nota para el personal es {number}.",
  "admin.accessions.generate_deed.on_signed_on": "el {signedOn}",
  "admin.accessions.generate_deed.marked_as_signed_what": "Marcada como firmada{what}.",
  "admin.accessions.generate_deed.marked_as_sent": "Marcada como enviada.",
  "admin.accessions.gift_letter.gift_letter": "Carta de donación",
  "admin.accessions.gift_letter.this_donor_doesn_t_exist":
    "Este donante no existe o usted no puede verlo.",
  "admin.accessions.gift_letter.loading": "Cargando…",
  "admin.accessions.gift_letter.no_such_gift": "No existe esa donación",
  "admin.accessions.gift_letter.this_gift_doesn_t_exist":
    "Esta donación no existe o usted no puede verla.",
  "admin.accessions.gift_letter.a_thank_you_letter_and":
    "Una carta de agradecimiento y recibo por esta donación. Compare la redacción del recibo con sus propias normas fiscales, cambie lo que quiera y luego imprímala o guárdela como PDF desde la ventana de impresión. Oculus no conserva la carta.",
  "admin.accessions.gift_letter.the_amount_isn_t_shown":
    "No se le muestra el monto (se necesita el permiso de Finanzas), así que la carta no lo incluye. Escríbalo abajo si corresponde.",
  "admin.accessions.gift_letter.date": "Fecha",
  "admin.accessions.gift_letter.name_and_address": "Nombre y dirección",
  "admin.accessions.gift_letter.greeting": "Saludo",
  "admin.accessions.gift_letter.letter": "Carta",
  "admin.accessions.gift_letter.leave_an_empty_line_between":
    "Deje una línea en blanco entre párrafos.",
  "admin.accessions.gift_letter.closing": "Despedida",
  "admin.accessions.gift_letter.signed_by": "Firmada por",
  "admin.accessions.gift_letter.their_title": "Su cargo",
  "admin.accessions.gift_letter.print_the_letter": "Imprimir la carta",
  "admin.accessions.gift_letter.start_again": "Empezar de nuevo",
  "admin.accessions.gift_letter.the_letter_as_it_prints": "La carta tal como se imprime",
  "admin.accessions.gift_letter.in_cash": "en efectivo",
  "admin.accessions.gift_letter.by_cheque": "con cheque",
  "admin.accessions.gift_letter.by_card": "con tarjeta",
  "admin.accessions.gift_letter.by_bank_transfer": "por transferencia bancaria",
  "admin.accessions.gift_letter.in_kind": "en especie",
  "admin.accessions.gift_letter.of_amount": "de {amount}",
  "admin.accessions.gift_letter.cheque_cheque_number": "(cheque {chequeNumber})",
  "admin.accessions.gift_letter.dear_donor": "Estimado/a {donor}:",
  "admin.accessions.gift_letter.on_behalf_of_organization_name_thank":
    "En nombre de {organizationName}, le agradecemos su generosa donación{amount}",
  "admin.accessions.gift_letter.received_on_received_on_what_cheque":
    "recibida el {receivedOn}{what}{cheque}.",
  "admin.accessions.gift_letter.your_support_keeps_our_community_s":
    "Su apoyo mantiene a salvo la historia de nuestra comunidad para quienes vengan después.",
  "admin.accessions.gift_letter.please_keep_this_letter_as_your":
    "Conserve esta carta como su recibo. No se proporcionaron bienes ni servicios a cambio de esta donación.",
  "admin.accessions.gift_letter.with_thanks": "Con agradecimiento,",
  "admin.accessions.gift_letter.friend": "Amigo",
  "admin.accessions.gift_letter.donor": "Donante",
  "admin.accessions.giving.memberships": "Membresías",
  "admin.accessions.giving.this_couldn_t_be_loaded":
    "No se pudo cargar esto. Intente de nuevo más tarde.",
  "admin.accessions.giving.loading": "Cargando…",
  "admin.accessions.giving.memberships_aren_t_yours_to": "Usted no puede ver las membresías aquí.",
  "admin.accessions.giving.no_memberships_yet": "Todavía no hay membresías.",
  "admin.accessions.giving.never_expires": " · no vence nunca",
  "admin.accessions.giving.gifts": "Donaciones",
  "admin.accessions.giving.gifts_aren_t_yours_to": "Usted no puede ver las donaciones aquí.",
  "admin.accessions.giving.no_gifts_recorded_yet": "Todavía no hay donaciones registradas.",
  "admin.accessions.giving.amount_hidden": "Monto oculto",
  "admin.accessions.giving.not_yet_thanked": " · sin agradecer todavía",
  "admin.accessions.giving.anonymous": " · anónima",
  "admin.accessions.giving.voided": " · anulada",
  "admin.accessions.giving.pledges": "Compromisos de donación",
  "admin.accessions.giving.pledges_aren_t_yours_to":
    "Usted no puede ver los compromisos de donación aquí.",
  "admin.accessions.giving.no_pledges": "No hay compromisos de donación.",
  "admin.accessions.giving.volunteering": "Voluntariado",
  "admin.accessions.giving.volunteering_isn_t_yours_to": "Usted no puede ver el voluntariado aquí.",
  "admin.accessions.giving.not_recorded_as_a_volunteer": "No está registrado como voluntario.",
  "admin.accessions.giving.no_membership_levels_are_set":
    "Todavía no hay niveles de membresía configurados (Configuración del sistema).",
  "admin.accessions.giving.add_a_membership": "Agregar una membresía",
  "admin.accessions.giving.level": "Nivel",
  "admin.accessions.giving.joined_yyyy_mm_dd": "Fecha de ingreso (YYYY-MM-DD)",
  "admin.accessions.giving.expires_yyyy_mm_dd_optional": "Vence (YYYY-MM-DD, opcional)",
  "admin.accessions.giving.add_membership": "Agregar membresía",
  "admin.accessions.giving.record_a_gift": "Registrar una donación",
  "admin.accessions.giving.never_type_a_card_or":
    "Nunca escriba un número de tarjeta o de cuenta: Oculus registra pagos, no cobra ninguno.",
  "admin.accessions.giving.received_yyyy_mm_dd": "Recibida (YYYY-MM-DD)",
  "admin.accessions.giving.amount": "Monto",
  "admin.accessions.giving.currency": "Moneda",
  "admin.accessions.giving.how_it_was_paid": "Forma de pago",
  "admin.accessions.giving.fund": "Fondo",
  "admin.accessions.giving.record_gift": "Registrar donación",
  "admin.accessions.giving.log_volunteer_hours": "Registrar horas de voluntariado",
  "admin.accessions.giving.day_yyyy_mm_dd": "Día (YYYY-MM-DD)",
  "admin.accessions.giving.hours": "Horas",
  "admin.accessions.giving.task": "Tarea",
  "admin.accessions.giving.log_hours": "Registrar horas",
  "admin.accessions.giving.cash": "Efectivo",
  "admin.accessions.giving.cheque": "Cheque",
  "admin.accessions.giving.card": "Tarjeta",
  "admin.accessions.giving.bank_transfer": "Transferencia bancaria",
  "admin.accessions.giving.online": "En línea",
  "admin.accessions.giving.in_kind": "En especie",
  "admin.accessions.giving.other": "Otro",
  "admin.accessions.giving.not_saved_your_role_doesn_t":
    "No se guardó: su rol no incluye esto (Relaciones con donantes, y Finanzas para los montos).",
  "admin.accessions.giving.not_saved_messages": "No se guardó: {messages}",
  "admin.accessions.giving.not_saved_problem": "No se guardó. {problem}",
  "admin.accessions.giving.expires_expires_on": "vence {expiresOn}",
  "admin.accessions.giving.level_key_joined_joined_on_what":
    "{levelKey} · ingresó {joinedOn}{what} · {status}",
  "admin.accessions.giving.thanked_acknowledged_on": "agradecida {acknowledgedOn}",
  "admin.accessions.giving.letter_for_the_gift_of_received":
    "Carta por la donación del {receivedOn}",
  "admin.accessions.giving.n_payments_schedule":
    "{installments, plural, one {en un solo pago} other {# pagos, {schedule}}}",
  "admin.accessions.giving.overdue_overdue": "{overdue} vencido",
  "admin.accessions.giving.next_next_due_on": "próximo {nextDueOn}",
  "admin.accessions.giving.paid_paid_remaining_to_go_what":
    "pagado {paid}, faltan {remaining}{what}{what2}",
  "admin.accessions.giving.active": "Activo",
  "admin.accessions.giving.inactive": "Inactivo",
  "admin.accessions.giving.what_volunteer_what2": "Voluntario {what}{what2}.",
  "admin.accessions.giving.total_hours_number_hours_in_all": "{totalHours, number} horas en total.",
  "admin.accessions.giving.worked_on_hours_h_task_what": "{workedOn} · {hours} h · {task}{what}",
  "admin.accessions.giving.the_membership_is_saved": "La membresía se guardó.",
  "admin.accessions.giving.choose": "Elegir…",
  "admin.accessions.giving.the_gift_is_recorded": "La donación quedó registrada.",
  "admin.accessions.giving.none": "Ninguno",
  "admin.accessions.giving.the_hours_are_logged": "Las horas quedaron registradas.",
  "admin.accessions.giving_setup.this_couldn_t_be_loaded": "No se pudo cargar esto.",
  "admin.accessions.giving_setup.loading": "Cargando…",
  "admin.accessions.giving_setup.these_aren_t_yours_to": "Usted no puede ver esto.",
  "admin.accessions.giving_setup.none_yet": "Ninguno todavía.",
  "admin.accessions.giving_setup.retired": " · retirado",
  "admin.accessions.giving_setup.key": "Clave",
  "admin.accessions.giving_setup.lower_case_letters_digits_and":
    "Letras minúsculas, dígitos y guiones bajos; nunca cambia.",
  "admin.accessions.giving_setup.name": "Nombre",
  "admin.accessions.giving_setup.add": "Agregar",
  "admin.accessions.giving_setup.volunteer_hours_by_year": "Horas de voluntariado por año",
  "admin.accessions.giving_setup.only_people_who_see_donors":
    "Solo quienes ven donantes en todos los sitios ven las horas de toda la organización.",
  "admin.accessions.giving_setup.no_hours_logged_yet": "Todavía no hay horas registradas.",
  "admin.accessions.giving_setup.year": "Año",
  "admin.accessions.giving_setup.hours": "Horas",
  "admin.accessions.giving_setup.volunteers": "Voluntarios",
  "admin.accessions.giving_setup.members_due_to_renew_next":
    "Miembros por renovar (próximos 30 días)",
  "admin.accessions.giving_setup.memberships_aren_t_yours_to": "Usted no puede ver las membresías.",
  "admin.accessions.giving_setup.nobody_is_due_to_renew": "Nadie tiene que renovar.",
  "admin.accessions.giving_setup.no_email_saved": " · sin correo guardado",
  "admin.accessions.giving_setup.a_note_for_the_reminder":
    "Una nota para el recordatorio (opcional)",
  "admin.accessions.giving_setup.plain_text_how_to_renew":
    "Texto sin formato: cómo renovar, por ejemplo. Nunca un número de tarjeta o de cuenta.",
  "admin.accessions.giving_setup.mailing_lists": "Listas de correo",
  "admin.accessions.giving_setup.a_spreadsheet_csv_for_printing":
    "Una hoja de cálculo (CSV) para imprimir etiquetas o para un servicio de correo propio. Contiene datos privados: guárdela en un lugar seguro y elimínela cuando termine. Las listas se detienen en 5,000 personas (500 para quien ve donantes solo en algunos sitios).",
  "admin.accessions.giving_setup.download_members": "Descargar miembros",
  "admin.accessions.giving_setup.download_every_saved_contact":
    "Descargar todos los contactos guardados",
  "admin.accessions.giving_setup.gifts_by_year": "Donaciones por año",
  "admin.accessions.giving_setup.only_people_with_finances_on":
    "Solo quienes tienen Finanzas en todos los sitios ven estos totales.",
  "admin.accessions.giving_setup.no_gifts_recorded_yet": "Todavía no hay donaciones registradas.",
  "admin.accessions.giving_setup.given": "Donado",
  "admin.accessions.giving_setup.gifts": "Donaciones",
  "admin.accessions.giving_setup.giving_setup_and_totals": "Configuración y totales de donaciones",
  "admin.accessions.giving_setup.membership_levels_funds_and_campaigns":
    "Niveles de membresía, fondos y campañas, y las horas que dieron los voluntarios. Los montos solo se muestran a quienes tienen el permiso de Finanzas; los totales, solo a quienes ven todas las donaciones.",
  "admin.accessions.giving_setup.membership_levels": "Niveles de membresía",
  "admin.accessions.giving_setup.funds": "Fondos",
  "admin.accessions.giving_setup.campaigns": "Campañas",
  "admin.accessions.giving_setup.not_saved_your_role_doesn_t":
    "No se guardó: su rol no incluye esto (los niveles son de los administradores del sistema; los fondos y las campañas requieren Finanzas).",
  "admin.accessions.giving_setup.not_saved_messages": "No se guardó: {messages}",
  "admin.accessions.giving_setup.not_saved_problem": "No se guardó. {problem}",
  "admin.accessions.giving_setup.dues_dues": "cuota {dues}",
  "admin.accessions.giving_setup.goal_goal": "meta {goal}",
  "admin.accessions.giving_setup.nothing_yet": "nada todavía",
  "admin.accessions.giving_setup.given_what": "donado {what}",
  "admin.accessions.giving_setup.definition_is_retired": "{definition} está retirado.",
  "admin.accessions.giving_setup.retire_definition": "Retirar {definition}",
  "admin.accessions.giving_setup.add_to_title": "Agregar a {title}",
  "admin.accessions.giving_setup.added": "Agregado.",
  "admin.accessions.giving_setup.ends_expires_on": "termina {expiresOn}",
  "admin.accessions.giving_setup.reminded_last_reminded_at":
    "recordatorio enviado {lastRemindedAt}",
  "admin.accessions.giving_setup.skipped_number_not_sent": "{skipped, number} sin enviar",
  "admin.accessions.giving_setup.sent_sent_what": "{sent} enviados{what}.",
  "admin.accessions.giving_setup.not_sent_oculus_has_no_email":
    "No se envió: Oculus no tiene el correo configurado.",
  "admin.accessions.giving_setup.send_reminders_to_with_email_number":
    "Enviar recordatorios a {withEmail, number} con correo",
  "admin.accessions.giving_setup.level": "Nivel",
  "admin.accessions.giving_setup.email": "Correo electrónico",
  "admin.accessions.giving_setup.phone": "Teléfono",
  "admin.accessions.giving_setup.address": "Dirección",
  "admin.accessions.giving_setup.people_number_people_in_the_list":
    "{people, number} personas en la lista.",
  "admin.accessions.giving_setup.donors": "Donantes",
  "admin.accessions.giving_setup.not_downloaded_role":
    "No se descargó: su rol no incluye esto (los niveles son de los administradores del sistema; los fondos y las campañas requieren Finanzas).",
  "admin.accessions.giving_setup.not_downloaded": "No se descargó. {messages}",
  "admin.accessions.held_back.records_held_back": "Registros retenidos",
  "admin.accessions.held_back.withdrawing": "Retirando…",
  "admin.accessions.held_back.you_may_not_unpublish_records_ask":
    "Usted no puede retirar registros de la publicación. Pida a alguien que pueda publicar que lo retire.",
  "admin.accessions.held_back.it_can_t_be_found_or": "No se encuentra o usted no puede verlo.",
  "admin.accessions.held_back.it_changed_just_now_try_again":
    "Cambió hace un momento. Intente de nuevo.",
  "admin.accessions.held_back.record_id": "Registro {id}",
  "admin.accessions.held_back.withdrawn_it_is_unpublished_now":
    "Retirado: ahora no está publicado.",
  "admin.accessions.held_back.it_isn_t_published_any_more":
    "Ya no está publicado: no hay nada que retirar.",
  "admin.accessions.held_back.n_published_records_are_held_back":
    "{count, plural, one {# registro publicado está retenido ahora} other {# registros publicados están retenidos ahora}}",
  "admin.accessions.held_back.this_accession_now_holds_these_records":
    "Este ingreso ahora mantiene {count, plural, one {este registro retenido} other {estos registros retenidos}} fuera del alcance del público: los sitios públicos dejan de mostrar{count, plural, one {lo} other {los}}, pero {count, plural, one {sigue marcado como publicado} other {siguen marcados como publicados}}. Puede retirar{count, plural, one {lo} other {los}} para marcar{count, plural, one {lo} other {los}} también como no {count, plural, one {publicado} other {publicados}}, o dejar{count, plural, one {lo como está} other {los como están}}.",
  "admin.accessions.held_back.withdraw_id": "Retirar {id}",
  "admin.accessions.held_back.id_wasn_t_withdrawn_outcome": "No se retiró {id}. {outcome}",
  "admin.accessions.held_back.withdraw_all_left_number": "Retirar todos ({left, number})",
  "admin.accessions.printouts.accession_register": "Registro de ingresos",
  "admin.accessions.printouts.every_accession_in_the_order":
    "Todos los ingresos en el orden en que llegaron, con su escritura de donación: la constancia de qué entró, de quién y cuándo. Imprímalo para los archivos o descárguelo como hoja de cálculo.",
  "admin.accessions.printouts.loading_the_whole_register": "Cargando el registro completo…",
  "admin.accessions.printouts.received_from": "Recibido de",
  "admin.accessions.printouts.a_day_such_as_2026":
    "Un día como 2026-01-31. Déjelo vacío para empezar por el primer ingreso.",
  "admin.accessions.printouts.received_to": "Recibido hasta",
  "admin.accessions.printouts.a_day_such_as_2026_2":
    "Un día como 2026-12-31. Déjelo vacío para llegar hasta el más reciente.",
  "admin.accessions.printouts.print_the_register": "Imprimir el registro",
  "admin.accessions.printouts.download_as_csv": "Descargar como CSV",
  "admin.accessions.printouts.no_accessions_received_in_these":
    "No se recibieron ingresos en estos días.",
  "admin.accessions.printouts.accessions_in_the_order_received": "Ingresos en orden de recepción",
  "admin.accessions.printouts.staff_only_this_register_names":
    "Solo para el personal: este registro nombra a los donantes. Guarde las copias impresas con los expedientes de ingreso.",
  "admin.accessions.printouts.no_such_accession": "No existe ese ingreso",
  "admin.accessions.printouts.thank_you_letter": "Carta de agradecimiento",
  "admin.accessions.printouts.this_accession_doesn_t_exist":
    "Este ingreso no existe o usted no puede verlo.",
  "admin.accessions.printouts.loading": "Cargando…",
  "admin.accessions.printouts.the_donor_s_saved_address":
    "No se le muestra la dirección guardada del donante, así que la carta empieza sin ella. Escríbala abajo.",
  "admin.accessions.printouts.date": "Fecha",
  "admin.accessions.printouts.name_and_address": "Nombre y dirección",
  "admin.accessions.printouts.one_line_each_as_it": "Un dato por línea, tal como va en el sobre.",
  "admin.accessions.printouts.greeting": "Saludo",
  "admin.accessions.printouts.letter": "Carta",
  "admin.accessions.printouts.leave_an_empty_line_between": "Deje una línea vacía entre párrafos.",
  "admin.accessions.printouts.closing": "Despedida",
  "admin.accessions.printouts.signed_by": "Firmada por",
  "admin.accessions.printouts.their_title": "Cargo de quien firma",
  "admin.accessions.printouts.such_as_collections_manager_optional":
    "Por ejemplo, Gestor de colecciones. Opcional.",
  "admin.accessions.printouts.print_the_letter": "Imprimir la carta",
  "admin.accessions.printouts.start_again": "Empezar de nuevo",
  "admin.accessions.printouts.the_letter_as_it_prints": "La carta tal como se imprime",
  "admin.accessions.printouts.all_accessions": "Todos los ingresos",
  "admin.accessions.printouts.from_from": "desde {from}",
  "admin.accessions.printouts.to_to": "hasta {to}",
  "admin.accessions.printouts.received_what_what2": "Recibidos {what}{what2}",
  "admin.accessions.printouts.accessions": "Ingresos",
  "admin.accessions.printouts.this_register_stops_at_the_first":
    "Este registro se detiene en los primeros {accessions, number} ingresos que Oculus pudo reunir de una vez; pueden faltar los más antiguos.",
  "admin.accessions.printouts.organization_name_accession_register":
    "{organizationName}: registro de ingresos",
  "admin.accessions.printouts.range_n_accessions_printed_today_by":
    "{range} · {count, plural, one {# ingreso} other {# ingresos}} · Impreso {today} por {displayName}",
  "admin.accessions.printouts.accession": "Ingreso",
  "admin.accessions.printouts.a_letter_thanking_source_agent_for":
    "Una carta de agradecimiento a {sourceAgent} por el ingreso {number}. Cambie lo que quiera y luego imprímala en su papel membretado o guárdela como PDF desde la ventana de impresión. Oculus no conserva la carta.",
  "admin.accessions.printouts.the_donor_s_saved_address_couldn":
    "No se pudo leer la dirección guardada del donante, así que la carta empieza sin ella. {problem}",
  "admin.accessions.refusal.loading": "Cargando…",
  "admin.accessions.signed_forms.signed_forms": "Formularios firmados",
  "admin.accessions.signed_forms.donor": "Donante",
  "admin.accessions.signed_forms.signed": "Firmado",
  "admin.accessions.signed_forms.state": "Estado",
  "admin.accessions.signed_forms.no_name_given": "(sin nombre)",
  "admin.accessions.signed_forms.deeds_of_gift_donors_signed":
    "Escrituras de donación que los donantes firmaron en línea. Revise cada una junto con el ingreso al que pertenece; su PDF firmado se conserva luego con ese ingreso.",
  "admin.accessions.signed_forms.no_signed_forms_are_waiting":
    "No hay formularios firmados pendientes de revisión.",
  "admin.accessions.signed_forms.the_signed_pdf_is_now":
    "El PDF firmado ahora se conserva con el ingreso.",
  "admin.accessions.signed_forms.the_signed_pdf_was_already":
    "El PDF firmado ya se conservaba con el ingreso.",
  "admin.accessions.signed_forms.open_the_accession": "Abrir el ingreso",
  "admin.accessions.signed_forms.review": "Revisar",
  "admin.accessions.signed_forms.check_the_answers_and_the":
    "Revise las respuestas y la firma, y luego elija el ingreso con el que llegaron estos materiales. La revisión es definitiva.",
  "admin.accessions.signed_forms.accession": "Ingreso",
  "admin.accessions.signed_forms.from_its_link":
    "Elegido porque el enlace del donante se creó para él. Elija otro si no es correcto.",
  "admin.accessions.signed_forms.choose_an_accession": "Elija un ingreso",
  "admin.accessions.signed_forms.the_accessions_can_t_be":
    "No se pueden listar los ingresos en este momento.",
  "admin.accessions.signed_forms.mark_reviewed": "Marcar como revisado",
  "admin.accessions.signed_forms.reject": "Rechazar",
  "admin.accessions.signed_forms.file_the_pdf_on_the": "Archivar el PDF en el ingreso",
  "admin.accessions.signed_forms.signed_form": "Formulario firmado",
  "admin.accessions.signed_forms.a_deed_of_gift": "Una escritura de donación",
  "admin.accessions.signed_forms.all_signed_forms": "Todos los formularios firmados",
  "admin.accessions.signed_forms.download_the_signed_pdf": "Descargar el PDF firmado",
  "admin.accessions.signed_forms.this_record_no_longer_matches":
    "Este registro ya no coincide con lo que firmó el donante: se cambió después de la firma. No se genera ninguna copia. Avise a quien administra el servidor.",
  "admin.accessions.signed_forms.proof_of_signing": "Prueba de firma",
  "admin.accessions.signed_forms.agreed_to_sign_electronically": "Aceptó firmar electrónicamente",
  "admin.accessions.signed_forms.received": "Recibido",
  "admin.accessions.signed_forms.from_address": "Desde la dirección",
  "admin.accessions.signed_forms.not_recorded": "No registrado",
  "admin.accessions.signed_forms.browser": "Navegador",
  "admin.accessions.signed_forms.digest_sha_256": "Resumen criptográfico (SHA-256)",
  "admin.accessions.signed_forms.matches_the_record": "Coincide con el registro.",
  "admin.accessions.signed_forms.doesn_t_match_the_record": "No coincide con el registro.",
  "admin.accessions.signed_forms.form_version": "Versión del formulario",
  "admin.accessions.signed_forms.waiting_for_review": "Pendiente de revisión",
  "admin.accessions.signed_forms.reviewed": "Revisado",
  "admin.accessions.signed_forms.rejected": "Rechazado",
  "admin.accessions.signed_forms.agreed": "Aceptado",
  "admin.accessions.signed_forms.not_agreed": "No aceptado",
  "admin.accessions.signed_forms.n_files": "{count, plural, one {# archivo} other {# archivos}}",
  "admin.accessions.signed_forms.drawn_signature_in_the_pdf": "Firma dibujada (en el PDF)",
  "admin.accessions.signed_forms.this_server_doesn_t_keep_files":
    "Este servidor no guarda archivos, así que el PDF firmado no se archivó en el ingreso. Descárguelo y consérvelo con los documentos del ingreso.",
  "admin.accessions.signed_forms.the_organization_s_file_space_is":
    "El espacio de archivos de la organización está lleno, así que el PDF firmado no se archivó. Libere espacio y vuelva a archivarlo.",
  "admin.accessions.signed_forms.the_server_s_disk_is_too":
    "El disco del servidor está demasiado lleno para guardar el PDF firmado. Consulte a quien administra el servidor y luego vuelva a archivarlo.",
  "admin.accessions.signed_forms.the_signed_pdf_is_larger_than":
    "El PDF firmado es más grande de lo que admite el servidor, así que no se archivó. Descárguelo y consérvelo con los documentos del ingreso.",
  "admin.accessions.signed_forms.the_accession_already_has_as_many":
    "El ingreso ya tiene todos los archivos que puede guardar, así que el PDF firmado no se archivó.",
  "admin.accessions.signed_forms.this_form_no_longer_matches_what":
    "Este formulario ya no coincide con lo que se firmó, así que no se archivó ninguna copia.",
  "admin.accessions.signed_forms.the_signed_pdf_wasn_t_filed":
    "El PDF firmado no se archivó en el ingreso. Intente archivarlo de nuevo.",
  "admin.accessions.signed_forms.n_signed_forms_are_waiting_for":
    "{count, plural, one {# formulario firmado está pendiente de revisión.} other {# formularios firmados están pendientes de revisión.}}",
  "admin.accessions.signed_forms.reviewed_or_rejected": "Revisados o rechazados",
  "admin.accessions.signed_forms.someone_has_reviewed_this_form_already":
    "Alguien ya revisó este formulario. Vuelva a cargarlo para ver qué decidió.",
  "admin.accessions.signed_forms.reviewing_signed_forms_is_for_people":
    "La revisión de formularios firmados es para quienes tienen el rol de relaciones con donantes y para los administradores.",
  "admin.accessions.signed_forms.this_form_no_longer_exists_or":
    "Este formulario ya no existe o usted no puede verlo.",
  "admin.accessions.signed_forms.choose_one_of_the_organization_s":
    "Elija uno de los ingresos de la organización.",
  "admin.accessions.signed_forms.only_a_form_reviewed_with_an":
    "Solo se archiva en un ingreso un formulario revisado con ese ingreso.",
  "admin.accessions.signed_forms.signed_form_donor_name": "Formulario firmado: {donorName}",
  "admin.accessions.signed_forms.signed_signed_at": "firmado {signedAt}.",
  "admin.assistant.claude_panel.claude": "Claude",
  "admin.assistant.claude_panel.conversation": "Conversación",
  "admin.assistant.claude_panel.close": "Cerrar",
  "admin.assistant.claude_panel.ask_claude_to_find_catalog":
    "Pida a Claude que busque, catalogue o corrija registros, adjunte archivos, configure un sitio o cree sus páginas. Solo puede hacer lo que usted puede hacer, y los cambios esperan a que usted pulse Confirmar.",
  "admin.assistant.claude_panel.changes_waiting_for_you": "Cambios que lo esperan",
  "admin.assistant.claude_panel.claude_wants_to": "Claude quiere:",
  "admin.assistant.claude_panel.changes_what_the_public_sees":
    " (cambia lo que ve el público o no se puede deshacer fácilmente)",
  "admin.assistant.claude_panel.confirm": "Confirmar",
  "admin.assistant.claude_panel.cancel": "Cancelar",
  "admin.assistant.claude_panel.confirm_or_cancel_the_waiting":
    "Primero confirme o cancele los cambios pendientes.",
  "admin.assistant.claude_panel.claude_is_working": "Claude está trabajando…",
  "admin.assistant.claude_panel.message_to_claude": "Mensaje para Claude",
  "admin.assistant.claude_panel.send": "Enviar",
  "admin.assistant.claude_panel.file_attachment": "archivo {attachment}",
  "admin.assistant.claude_panel.record_record_id": "registro {recordId}…",
  "admin.assistant.claude_panel.as_state": "como {state}",
  "admin.assistant.claude_panel.claude_is_off_for_you_right":
    "Claude está desactivado para usted en este momento. Un administrador del sistema puede activarlo en Configuración del sistema › Claude.",
  "admin.assistant.claude_panel.claude_couldn_t_be_reached_check":
    "No se pudo comunicar con Claude. Revise la conexión a internet e intente de nuevo.",
  "admin.assistant.claude_panel.anthropic_refused_the_organization_s_api":
    "Anthropic rechazó la clave de API de la organización. Un administrador del sistema debe reemplazarla.",
  "admin.assistant.claude_panel.claude_is_busy_just_now_try":
    "Claude está ocupado en este momento. Intente de nuevo en un minuto.",
  "admin.assistant.claude_panel.claude_declined_to_help_with_that":
    "Claude se negó a ayudar con eso.",
  "admin.assistant.claude_panel.something_went_wrong_talking_to_claude":
    "Algo salió mal al comunicarse con Claude. Intente de nuevo.",
  "admin.assistant.claude_panel.claude_stopped_after_many_steps_say":
    "Claude se detuvo después de muchos pasos. Escriba «go on» para que continúe.",
  "admin.assistant.claude_panel.new_conversation": "Nueva conversación",
  "admin.assistant.claude_panel.to_confirm_claude_s_changes":
    "Para confirmar los cambios de Claude",
  "admin.assistant.claude_panel.files_added": "Archivos: {added}",
  "admin.assistant.claude_panel.add_files": "Agregar archivos",
  "admin.assistant.claude_panel.used_replace_all": "Usado: {replaceAll}",
  "admin.assistant.connections.connect_claude": "Conectar Claude",
  "admin.assistant.connections.there_is_no_connection_request":
    "Aquí no hay ninguna solicitud de conexión.",
  "admin.assistant.connections.loading": "Cargando…",
  "admin.assistant.connections.this_request_has_expired_or":
    "Esta solicitud venció o ya se respondió. Empiece de nuevo desde Claude.",
  "admin.assistant.connections.connect_claude_to_oculus": "Conectar Claude a Oculus",
  "admin.assistant.connections.what_claude_may_do": "Lo que Claude puede hacer",
  "admin.assistant.connections.the_claude_connector_is_off":
    "El conector de Claude está desactivado para esta organización. Pida a un administrador del sistema que lo active en Configuración del sistema › Claude.",
  "admin.assistant.connections.you_don_t_have_a":
    "Usted todavía no tiene un nivel de Claude. Pida a un administrador del sistema que le asigne uno en Configuración del sistema › Claude.",
  "admin.assistant.connections.claude_can_never_do_more":
    "Claude nunca puede hacer más que usted, ni más de lo que permite su nivel de Claude:",
  "admin.assistant.connections.access": "Acceso",
  "admin.assistant.connections.allow": "Permitir",
  "admin.assistant.connections.cancel": "Cancelar",
  "admin.assistant.connections.going_back_to_claude": "Volviendo a Claude…",
  "admin.assistant.connections.no_connections": "No hay conexiones.",
  "admin.assistant.connections.person": "Persona",
  "admin.assistant.connections.app": "Aplicación",
  "admin.assistant.connections.connected": "Conectado",
  "admin.assistant.connections.last_used": "Último uso",
  "admin.assistant.connections.disconnect": "Desconectar",
  "admin.assistant.connections.never": "nunca",
  "admin.assistant.connections.claude_connections": "Conexiones de Claude",
  "admin.assistant.connections.claude_apps_you_connected_to":
    "Aplicaciones de Claude que conectó a Oculus con «Sign in with Oculus». Desconecte una y dejará de funcionar de inmediato; vuelva a conectarla desde Claude para usarla otra vez.",
  "admin.assistant.connections.your_connections": "Sus conexiones",
  "admin.assistant.connections.read_only": "Solo lectura",
  "admin.assistant.connections.search_and_read_records_sites_files":
    "Buscar y leer registros, sitios, archivos y Problemas. Sin cambios.",
  "admin.assistant.connections.read_and_make_changes": "Leer y hacer cambios",
  "admin.assistant.connections.also_create_and_edit_records_and":
    "También crear y editar registros y borradores. No se publica ni se elimina nada.",
  "admin.assistant.connections.everything_my_claude_level_allows":
    "Todo lo que permite mi nivel de Claude",
  "admin.assistant.connections.also_publish_withdraw_delete_and_change":
    "También publicar, retirar, eliminar y cambiar la configuración del sitio. Claude le pregunta antes de cada una de estas acciones.",
  "admin.assistant.connections.oculus_doesn_t_know_the_app":
    "Oculus no conoce la aplicación que lo envió aquí. Quite el conector de Oculus en Claude y agréguelo de nuevo.",
  "admin.assistant.connections.the_app_asked_to_send_you":
    "La aplicación pidió devolverlo a un lugar que no registró. No se conectó nada.",
  "admin.assistant.connections.the_app_s_request_was_incomplete":
    "La solicitud de la aplicación estaba incompleta o usaba un método de inicio de sesión que Oculus no permite. No se conectó nada.",
  "admin.assistant.connections.everything_you_may_do_yourself": "todo lo que usted puede hacer",
  "admin.assistant.connections.n_chosen_sites_with_the_abilities":
    "{sites, plural, one {# sitio elegido} other {# sitios elegidos}}, con las capacidades que marcó su administrador del sistema",
  "admin.assistant.connections.to_connect_claude_to_your_account":
    "Para conectar Claude a su cuenta",
  "admin.assistant.connections.name_wants_to_work_in_oculus":
    "{name} quiere trabajar en Oculus en su nombre. Cuando lo permita, volverá a {name2}.",
  "admin.assistant.connections.what_level_sites_with_a_site":
    "{what} {level}. Los sitios con contraseña de sitio siguen bloqueados con ella. Todo lo que hace queda en el registro de acciones de Claude.",
  "admin.assistant.connections.ended_to_locale_date_string": "Finalizada {toLocaleDateString}",
  "admin.authorities.authorities.nothing": "Nada",
  "admin.authorities.authorities.authorities": "Autoridades",
  "admin.authorities.authorities.add_a_person_guided": "Agregar una persona, con guía",
  "admin.authorities.authorities.data_cleaning": "Limpieza de datos",
  "admin.authorities.authorities.link_typed_names": "Enlazar nombres escritos",
  "admin.authorities.authorities.kind": "Clase",
  "admin.authorities.authorities.needs_attention": "Requiere atención",
  "admin.authorities.authorities.search_by_name": "Buscar por nombre",
  "admin.authorities.authorities.words_of_the_name_in": "Palabras del nombre, en cualquier orden.",
  "admin.authorities.authorities.search": "Buscar",
  "admin.authorities.authorities.clear_search": "Borrar la búsqueda",
  "admin.authorities.authorities.this_site_has_more_of":
    "Este sitio tiene más de estos de los que la lista puede revisar a la vez: solo se muestran, buscan y revisan los primeros 20,000 por nombre.",
  "admin.authorities.authorities.loading_authorities": "Cargando autoridades…",
  "admin.authorities.authorities.load_them_again": "Cargarlas de nuevo",
  "admin.authorities.authorities.none_match_try_other_words":
    "Ninguna coincide. Pruebe otras palabras o muestre todas.",
  "admin.authorities.authorities.name": "Nombre",
  "admin.authorities.authorities.used_by": "Usado por",
  "admin.authorities.authorities.status": "Estado",
  "admin.authorities.authorities.pages": "Páginas",
  "admin.authorities.authorities.previous_page": "Página anterior",
  "admin.authorities.authorities.next_page": "Página siguiente",
  "admin.authorities.authorities.the_people_families_organizations_places_and":
    "Las personas, familias, organizaciones, lugares y acontecimientos de {siteName} a los que los registros enlazan como creadores, donantes, materias y lugares. Encuentre los que requieren atención y vea todos los registros que usan cada uno.",
  "admin.authorities.authorities.new_person_family_or_organization":
    "Nueva persona, familia u organización",
  "admin.authorities.authorities.show_all": "Mostrar todo",
  "admin.authorities.authorities.the_authorities_couldn_t_be_loaded":
    "No se pudieron cargar las autoridades. {problem}",
  "admin.authorities.authorities.this_site_has_no_kind_yet": "Este sitio todavía no tiene {kind}.",
  "admin.authorities.authorities.kind_page_pages_number": "{kind}, página {pages, number}",
  "admin.authorities.authorities.n_records":
    "{linkedRecords, plural, one {# registro} other {# registros}}",
  "admin.authorities.authority_screen.back_to_authorities": "Volver a Autoridades",
  "admin.authorities.authority_screen.loading": "Cargando…",
  "admin.authorities.authority_screen.authority_not_found":
    "No se encontró el registro de autoridad",
  "admin.authorities.authority_screen.there_is_no_such_authority":
    "No existe ese registro de autoridad en este sitio, o no se pudo cargar.",
  "admin.authorities.authority_screen.open_the_record": "Abrir el registro",
  "admin.authorities.authority_screen.needs_attention": "Requiere atención",
  "admin.authorities.authority_screen.related_people_families_and_organizations":
    "Personas, familias y organizaciones relacionadas",
  "admin.authorities.authority_screen.none_recorded_add_them_in":
    "No hay ninguna registrada. Agréguelas en los campos de relación del registro, en cualquiera de los dos: cada una se muestra en ambos.",
  "admin.authorities.authority_screen.not_every_relationship_could_be":
    "No se pudieron listar aquí todas las relaciones: hay demasiadas, o leerlas tardó demasiado.",
  "admin.authorities.authority_screen.records_that_use_it": "Registros que lo usan",
  "admin.authorities.authority_screen.no_record_on_this_site":
    "Ningún registro de este sitio enlaza a él.",
  "admin.authorities.authority_screen.record": "Registro",
  "admin.authorities.authority_screen.field": "Campo",
  "admin.authorities.authority_screen.shown_on_the_link_as": "Se muestra en el enlace como",
  "admin.authorities.authority_screen.relationship_from_this_side": "Relación, desde este lado",
  "admin.authorities.authority_screen.status": "Estado",
  "admin.authorities.authority_screen.pages": "Páginas",
  "admin.authorities.authority_screen.previous_page": "Página anterior",
  "admin.authorities.authority_screen.next_page": "Página siguiente",
  "admin.authorities.authority_screen.used_by_n_records_on_this":
    "Usado por {linked, plural, one {# registro} other {# registros}} en este sitio",
  "admin.authorities.authority_screen.n_links":
    "({staleLabels, plural, one {# enlace} other {# enlaces}})",
  "admin.authorities.authority_screen.recorded_on_their_record": "(anotado en su registro)",
  "admin.authorities.authority_screen.records_linking_to_title_page_pages":
    "Registros que enlazan a {title}, página {pages, number}",
  "admin.authorities.data_cleaning.data_cleaning": "Limpieza de datos",
  "admin.authorities.data_cleaning.back_to_authorities": "Volver a Autoridades",
  "admin.authorities.data_cleaning.show": "Mostrar",
  "admin.authorities.data_cleaning.look_each_heading_up_on":
    "Busque cada encabezamiento en id.loc.gov y agregue su dirección (URI), o déjelo si no tiene, como un encabezamiento formado con subdivisiones. Las direcciones de Nomenclature 4.0 se guardan como https://nomenclature.info/nom/ y el número del término, y las de GNIS como la página del USGS del accidente geográfico según su Feature ID.",
  "admin.authorities.data_cleaning.a_link_keeps_the_name":
    "Un enlace conserva el nombre que se le dio al crearlo. Cuando se cambia el nombre del registro enlazado, actualice la etiqueta, o consérvela si la diferencia es intencional.",
  "admin.authorities.data_cleaning.loading": "Cargando…",
  "admin.authorities.data_cleaning.nothing_to_clean_up_here": "No hay nada que limpiar aquí.",
  "admin.authorities.data_cleaning.heading": "Encabezamiento",
  "admin.authorities.data_cleaning.vocabulary": "Vocabulario",
  "admin.authorities.data_cleaning.used": "Usado",
  "admin.authorities.data_cleaning.for_example": "Por ejemplo",
  "admin.authorities.data_cleaning.record": "Registro",
  "admin.authorities.data_cleaning.field": "Campo",
  "admin.authorities.data_cleaning.label_on_the_link": "Etiqueta en el enlace",
  "admin.authorities.data_cleaning.name_of_the_record_it": "Nombre del registro al que enlaza",
  "admin.authorities.data_cleaning.pages": "Páginas",
  "admin.authorities.data_cleaning.previous_page": "Página anterior",
  "admin.authorities.data_cleaning.next_page": "Página siguiente",
  "admin.authorities.data_cleaning.lc_subject_headings": "Encabezamientos de materia de la LC",
  "admin.authorities.data_cleaning.lc_name_authority_file":
    "Archivo de autoridades de nombres de la LC",
  "admin.authorities.data_cleaning.lc_genre_form_terms": "Términos de género y forma de la LC",
  "admin.authorities.data_cleaning.headings_and_links_on_site_name":
    "Encabezamientos y enlaces de {siteName} que conviene revisar. Nada de lo que hay aquí cambia un registro: abra uno para corregirlo.",
  "admin.authorities.data_cleaning.library_of_congress_terms_with_no":
    "Términos de la Library of Congress sin dirección",
  "admin.authorities.data_cleaning.link_labels_that_differ_from_the":
    "Etiquetas de enlace que difieren del nombre",
  "admin.authorities.data_cleaning.the_report_couldn_t_be_loaded":
    "No se pudo cargar el informe. {problem}",
  "admin.authorities.data_cleaning.total_number_headings_with_no_address":
    "{total, number} encabezamientos sin dirección, página {pages, number}",
  "admin.authorities.data_cleaning.n_times_on_n_records":
    "{uses, plural, one {una vez} other {# veces}} en {records, plural, one {# registro} other {# registros}}",
  "admin.authorities.data_cleaning.total_number_links_page_pages_number":
    "{total, number} enlaces, página {pages, number}",
  "admin.authorities.eac_cpf_import.import_an_eac_cpf_file": "Importar un archivo EAC-CPF",
  "admin.authorities.eac_cpf_import.an_authority_record_from_another":
    "Un registro de autoridad del sistema de otro archivo (EAC-CPF 2.0 o 1.x) se convierte aquí en un borrador nuevo. Revíselo primero: no se guarda nada hasta que lo importe.",
  "admin.authorities.eac_cpf_import.there_is_no_template_for":
    "Todavía no hay una plantilla para personas, familias y organizaciones. Un administrador del sistema agrega una en Plantillas (Empezar a partir de una norma: ISAAR(CPF)).",
  "admin.authorities.eac_cpf_import.template": "Plantilla",
  "admin.authorities.eac_cpf_import.check_the_file": "Revisar el archivo",
  "admin.authorities.eac_cpf_import.close": "Cerrar",
  "admin.authorities.eac_cpf_import.likely_the_same_as": "Probablemente es igual que:",
  "admin.authorities.eac_cpf_import.what_the_import_says": "Lo que dice la importación",
  "admin.authorities.eac_cpf_import.import_as_a_draft": "Importar como borrador",
  "admin.authorities.eac_cpf_import.functions": "Funciones que describe",
  "admin.authorities.eac_cpf_import.function_here": "ya está aquí, así que no se crea otra vez",
  "admin.authorities.eac_cpf_import.make_functions":
    "Crear también un registro borrador para cada función, enlazado a este ({template})",
  "admin.authorities.eac_cpf_import.no_function_template":
    "Se conservan solo por nombre. Para conservar sus fechas y descripciones, un administrador del sistema primero agrega una plantilla de función en Plantillas (Empezar a partir de una norma: Function (ISDF)).",
  "admin.authorities.eac_cpf_import.functions_left":
    "Se creó el borrador. Algunas funciones requieren revisión:",
  "admin.authorities.eac_cpf_import.open_the_draft": "Abrir el borrador",
  "admin.authorities.eac_cpf_import.file": "Archivo",
  "admin.authorities.eac_cpf_import.it_becomes_a_draft_agent_type":
    "Se convierte en un borrador de {agentType}: {name}",
  "admin.authorities.eac_cpf_import.import_it_only_if_it_is":
    "Impórtelo solo si se trata de otro distinto.",
  "admin.authorities.link_names.link_them_to": "Enlazarlos a",
  "admin.authorities.link_names.the_record_s_id": "ID del registro",
  "admin.authorities.link_names.open_the_authority_and_copy":
    "Abra el registro de autoridad y copie el ID de su dirección.",
  "admin.authorities.link_names.linking": "Enlazando…",
  "admin.authorities.link_names.new_agent":
    "Todavía no hay nadie aquí: agréguelo a partir de este nombre",
  "admin.authorities.link_names.new_agent_type": "¿Qué es?",
  "admin.authorities.link_names.agent_type.person": "Una persona",
  "admin.authorities.link_names.agent_type.family": "Una familia",
  "admin.authorities.link_names.agent_type.organization": "Una organización",
  "admin.authorities.link_names.new_agent_name": "Nombre",
  "admin.authorities.link_names.new_agent_name_help":
    "Como debe archivarse; para una persona, primero el apellido (Smith, Jane). Oculus primero busca nombres parecidos que ya estén aquí.",
  "admin.authorities.link_names.similar_found":
    "Puede que ya exista un registro para este nombre. Elíjalo arriba para enlazarlo, o agregue el nuevo de todos modos.",
  "admin.authorities.link_names.add_anyway": "Agregar «{name}» de todos modos y enlazar",
  "admin.authorities.link_names.link_typed_names": "Enlazar nombres escritos",
  "admin.authorities.link_names.back_to_authorities": "Volver a Autoridades",
  "admin.authorities.link_names.template": "Plantilla",
  "admin.authorities.link_names.names_typed_in": "Nombres escritos en",
  "admin.authorities.link_names.link_them_in": "Enlazarlos en",
  "admin.authorities.link_names.this_template_has_no_link":
    "Esta plantilla no tiene un campo de enlace para llenar. Primero agregue uno en Plantillas (un enlace a autoridades).",
  "admin.authorities.link_names.choose_a_template_the_field":
    "Elija una plantilla, el campo donde se escribieron los nombres y el campo de enlace que se va a llenar.",
  "admin.authorities.link_names.loading_names": "Cargando nombres…",
  "admin.authorities.link_names.no_names_left_to_link":
    "No quedan nombres por enlazar en este campo: todos los registros que tienen uno ya enlazan a algún lugar.",
  "admin.authorities.link_names.this_template_has_more_records":
    "Esta plantilla tiene más registros de los que se leen a la vez: enlace estos y luego vuelva a buscar.",
  "admin.authorities.link_names.pages": "Páginas",
  "admin.authorities.link_names.previous_page": "Página anterior",
  "admin.authorities.link_names.look_again": "Buscar de nuevo",
  "admin.authorities.link_names.next_page": "Página siguiente",
  "admin.authorities.link_names.a_person_family_or_organization":
    "una persona, familia u organización",
  "admin.authorities.link_names.a_place": "un lugar",
  "admin.authorities.link_names.an_event": "un acontecimiento",
  "admin.authorities.link_names.an_object": "un objeto",
  "admin.authorities.link_names.an_archival_description": "una descripción archivística",
  "admin.authorities.link_names.a_digital_file_record": "un registro de archivo digital",
  "admin.authorities.link_names.a_record_of_kind_kind": "un registro de la clase «{kind}»",
  "admin.authorities.link_names.you_may_not_edit_this_record": "No puede editar este registro.",
  "admin.authorities.link_names.saved_saved": "{saved} guardados",
  "admin.authorities.link_names.proposed_sent_for_review": "{proposed} enviados a revisión",
  "admin.authorities.link_names.skipped_left_as_they_were_they":
    "{skipped} sin cambios (ya enlazan a otro registro)",
  "admin.authorities.link_names.changed_since_left_as_they_were":
    "{changedSince} sin cambios (su nombre cambió después de que se leyó la lista)",
  "admin.authorities.link_names.failed_number_not_saved": "{failed, number} sin guardar",
  "admin.authorities.link_names.nothing_needed_changing": "No hizo falta cambiar nada.",
  "admin.authorities.link_names.the_first_records_number_are_linked":
    "los primeros {records, number} se enlazan de una vez",
  "admin.authorities.link_names.typed_as_names_on_n_records":
    "Escrito como {names} en {recordCount, plural, one {# registro} other {# registros}}{what}.",
  "admin.authorities.link_names.and_records_number_more": "y {records, number} más",
  "admin.authorities.link_names.another_record_paste_its_id": "Otro registro (pegue su ID)",
  "admin.authorities.link_names.choose": "Elegir…",
  "admin.authorities.link_names.title_is_kind_this_field_links":
    "«{title}» es {kind}; este campo enlaza a {linkKinds}. No se cambió nada.",
  "admin.authorities.link_names.the_record_to_link_to": "El registro al que se enlaza",
  "admin.authorities.link_names.link_these_n_records":
    "Enlazar {count, plural, one {este registro} other {estos # registros}}",
  "admin.authorities.link_names.n_records_with_a_name_to":
    "{count, plural, one {Se omite # registro con un nombre por enlazar: tiene un cambio pendiente de revisión.} other {Se omiten # registros con un nombre por enlazar: cada uno tiene un cambio pendiente de revisión.}} Apruebe, rechace o retire esos cambios y luego vuelva a buscar.",
  "admin.authorities.link_names.names_typed_as_plain_text_on":
    "Nombres escritos como texto simple en los registros de {siteName}, agrupados cuando probablemente son una misma persona, familia, organización, lugar o acontecimiento. Enlace cada grupo a su registro de autoridad: cada registro se guarda como una edición normal, con su historial, y se envía a revisión cuando su organización lo exige. El enlace muestra el nombre del registro de autoridad; el texto escrito queda como está.",
  "admin.authorities.link_names.the_names_couldn_t_be_loaded":
    "No se pudieron cargar los nombres. {problem}",
  "admin.authorities.merge_panel.merged": "Combinados",
  "admin.authorities.merge_panel.undo_the_merge": "Deshacer la combinación",
  "admin.authorities.merge_panel.merge_a_duplicate_into_this": "Combinar un duplicado con este",
  "admin.authorities.merge_panel.every_record_that_links_to":
    "Todos los registros que enlazan al duplicado enlazarán a este, y sus nombres se conservan aquí como variantes del nombre. Puede deshacerlo mientras esos registros no hayan vuelto a cambiar.",
  "admin.authorities.merge_panel.find_the_duplicate_by_name": "Buscar el duplicado por nombre",
  "admin.authorities.merge_panel.find": "Buscar",
  "admin.authorities.merge_panel.no_other_record_of_this":
    "Aquí ningún otro registro de esta clase tiene ese nombre.",
  "admin.authorities.merge_panel.possible_duplicates": "Posibles duplicados",
  "admin.authorities.merge_panel.confirm_the_merge": "Confirmar la combinación",
  "admin.authorities.merge_panel.merge": "Combinar",
  "admin.authorities.merge_panel.cancel": "Cancelar",
  "admin.authorities.merge_panel.title_was_merged_into_this_one":
    "{title} se combinó con este{moved, plural, one {: se movió el enlace de 1 registro.} other {: se movieron los enlaces de # registros.}} Queda como un registro sin uso; elimínelo cuando tenga la seguridad.",
  "admin.authorities.merge_panel.merge_title_into_this_one": "Combinar {title} con este",
  "admin.authorities.merge_panel.used_by_linked_records_number":
    "usado por {linkedRecords, number}",
  "admin.authorities.merge_panel.merge_name_into_name2": "¿Combinar {name} con {name2}?",
  "admin.authorities.queries.people_families_and_organizations":
    "Personas, familias y organizaciones",
  "admin.authorities.queries.places": "Lugares",
  "admin.authorities.queries.events": "Acontecimientos",
  "admin.authorities.queries.no_identifier_uri": "Sin URI de identificación",
  "admin.authorities.queries.link_labels_differ": "Etiquetas de enlace distintas",
  "admin.authorities.queries.likely_duplicate": "Probable duplicado",
  "admin.authorities.queries.not_used": "Sin uso",
  "admin.authorities.queries.not_tied_to_an_authority_file":
    "No está vinculado a un archivo de autoridades (Library of Congress, VIAF, Wikidata, GNIS y otros): agregue su dirección en un campo de enlace.",
  "admin.authorities.queries.some_records_still_show_an_older":
    "Algunos registros todavía muestran un nombre anterior en sus enlaces. Ábralos para actualizar la etiqueta, o consérvela si la diferencia es intencional.",
  "admin.authorities.queries.another_record_here_has_the_same":
    "Otro registro aquí tiene el mismo nombre en otro orden o forma. Compruebe si son el mismo y conserve uno.",
  "admin.authorities.queries.no_record_on_this_site_links":
    "Todavía ningún registro de este sitio enlaza a él.",
  "admin.collections.collections.collections": "Colecciones",
  "admin.collections.collections.new_collection": "Nueva colección",
  "admin.collections.collections.search_by_title": "Buscar por título",
  "admin.collections.collections.words_of_the_title_in": "Palabras del título, en cualquier orden.",
  "admin.collections.collections.search": "Buscar",
  "admin.collections.collections.clear_search": "Borrar la búsqueda",
  "admin.collections.collections.loading_collections": "Cargando colecciones…",
  "admin.collections.collections.load_them_again": "Cargarlas de nuevo",
  "admin.collections.collections.this_site_has_no_collections":
    "Este sitio todavía no tiene colecciones.",
  "admin.collections.collections.make_one_with_new_collection":
    " Cree una con Nueva colección o importe un instrumento de descripción.",
  "admin.collections.collections.none_match_try_other_words":
    "Ninguna coincide. Pruebe otras palabras.",
  "admin.collections.collections.title": "Título",
  "admin.collections.collections.level": "Nivel",
  "admin.collections.collections.identifier": "Identificador",
  "admin.collections.collections.below_it": "Debajo",
  "admin.collections.collections.status": "Estado",
  "admin.collections.collections.none": "Ninguno",
  "admin.collections.collections.pages": "Páginas",
  "admin.collections.collections.previous_page": "Página anterior",
  "admin.collections.collections.next_page": "Página siguiente",
  "admin.collections.collections.loading_the_collection": "Cargando la colección…",
  "admin.collections.collections.unit_not_found": "No se encontró la unidad",
  "admin.collections.collections.collection": "Colección",
  "admin.collections.collections.there_is_no_such_archival":
    "No existe esa unidad archivística en este sitio, o no es una que usted pueda ver.",
  "admin.collections.collections.these_parts_couldn_t_be":
    "No se pudieron cargar estas partes. Pulse para intentar de nuevo.",
  "admin.collections.collections.loading": "Cargando…",
  "admin.collections.collections.show_more_parts": "Mostrar más partes",
  "admin.collections.collections.add_a_part": "Agregar una parte",
  "admin.collections.collections.move": "Mover",
  "admin.collections.collections.where_it_is": "Dónde está",
  "admin.collections.collections.open_in_the_editor": "Abrir en el editor",
  "admin.collections.collections.parts": "Partes",
  "admin.collections.collections.nothing_is_filed_in_it": "Todavía no hay nada archivado en ella.",
  "admin.collections.collections.add_a_part_to_start":
    " Agregue una parte para empezar a organizarla.",
  "admin.collections.collections.up_and_down_move_between":
    "Arriba y Abajo pasan de una parte a otra. Derecha abre una parte y luego pasa a sus botones; Izquierda la cierra. Intro la abre en el editor.",
  "admin.collections.collections.filed_in_a_unit_you_can":
    "archivado en una unidad que usted no puede ver aquí",
  "admin.collections.collections.the_fonds_and_collections_of_site":
    "Los fondos y colecciones de {siteName}, con lo que está archivado en cada uno. Abra uno para ver sus series, expedientes y objetos, agregar partes o moverlas.",
  "admin.collections.collections.the_collections_couldn_t_be_loaded":
    "No se pudieron cargar las colecciones. {problem}",
  "admin.collections.collections.collections_page_pages_number":
    "Colecciones, página {pages, number}",
  "admin.collections.collections.this_collection_couldn_t_be_loaded":
    "No se pudo cargar esta colección. {problem}",
  "admin.collections.collections.couldn_t_load": "No se pudo cargar",
  "admin.collections.collections.loading_2": "Cargando",
  "admin.collections.collections.close": "Cerrar",
  "admin.collections.collections.open": "Abrir",
  "admin.collections.collections.add_a_part_to_title": "Agregar una parte a {title}",
  "admin.collections.collections.move_title": "Mover {title}",
  "admin.collections.collections.unit_unit2_below_it": "{unit} · {unit2} debajo",
  "admin.collections.collections.parts_of_title": "Partes de {title}",
  "admin.collections.unit_panels.loading": "Cargando…",
  "admin.collections.unit_panels.there_is_no_template_for":
    "Todavía no hay una plantilla para descripciones archivísticas. Un administrador del sistema agrega las plantillas.",
  "admin.collections.unit_panels.an_item_holds_nothing_add":
    "Un objeto no contiene nada: agregue partes a un expediente, una serie o una colección.",
  "admin.collections.unit_panels.title_required": "Título (obligatorio)",
  "admin.collections.unit_panels.level": "Nivel",
  "admin.collections.unit_panels.a_collection_or_a_fonds":
    "Una colección, o un fondo para todo lo que procede de un mismo origen. Dentro van las series, los expedientes y los objetos.",
  "admin.collections.unit_panels.template": "Plantilla",
  "admin.collections.unit_panels.the_fields_the_description_has":
    "Los campos que tiene la descripción.",
  "admin.collections.unit_panels.it_is_saved_as_a":
    "Se guarda como borrador y se abre en el editor de registros, donde usted la describe.",
  "admin.collections.unit_panels.make_the_collection": "Crear la colección",
  "admin.collections.unit_panels.make_the_part": "Crear la parte",
  "admin.collections.unit_panels.cancel": "Cancelar",
  "admin.collections.unit_panels.choose_the_unit_it_goes":
    "Elija la unidad en la que va, o el nivel superior. Todo lo archivado en ella se mueve con ella.",
  "admin.collections.unit_panels.find_a_unit_by_title": "Buscar una unidad por título",
  "admin.collections.unit_panels.find": "Buscar",
  "admin.collections.unit_panels.finding_units": "Buscando unidades…",
  "admin.collections.unit_panels.where_it_goes": "Dónde va",
  "admin.collections.unit_panels.no_other_units_here_yet": "Todavía no hay otras unidades aquí.",
  "admin.collections.unit_panels.no_unit_matches_try_other":
    "Ninguna unidad coincide. Pruebe otras palabras.",
  "admin.collections.unit_panels.more_units_match_type_more":
    "Coinciden más unidades: escriba más del título.",
  "admin.collections.unit_panels.move_it": "Moverla",
  "admin.collections.unit_panels.someone_else_changed_this_unit_a":
    "Otra persona cambió esta unidad hace un momento. Intente de nuevo: se moverá tal como está ahora.",
  "admin.collections.unit_panels.new_collection": "Nueva colección",
  "admin.collections.unit_panels.add_a_part_to_title": "Agregar una parte a {title}",
  "admin.collections.unit_panels.give_it_a_title": "Póngale un título.",
  "admin.collections.unit_panels.saved_as_a_draft_describe_it":
    "Guardado como borrador. Descríbalo aquí.",
  "admin.collections.unit_panels.the_templates_couldn_t_be_loaded":
    "No se pudieron cargar las plantillas. {problem}",
  "admin.collections.unit_panels.what_this_part_is_inside_level":
    "Qué es esta parte dentro de {level} «{title}».",
  "admin.collections.unit_panels.not_saved_problem": "No se guardó. {problem}",
  "admin.collections.unit_panels.choose_where_it_goes": "Elija dónde va.",
  "admin.collections.unit_panels.your_role_here_doesn_t_include":
    "Su rol aquí no incluye cambiar esta unidad.",
  "admin.collections.unit_panels.the_top_level": "el nivel superior",
  "admin.collections.unit_panels.the_unit_chosen": "la unidad elegida",
  "admin.collections.unit_panels.the_move_of_title_to_where":
    "El traslado de «{title}» a {where} espera revisión: se realiza cuando lo apruebe alguien que pueda publicar.",
  "admin.collections.unit_panels.moved_title_to_the_top_level":
    "Se movió «{title}» al nivel superior.",
  "admin.collections.unit_panels.moved_title_into_where": "Se movió «{title}» a {where}.",
  "admin.collections.unit_panels.move_title": "Mover {title}",
  "admin.collections.unit_panels.the_units_couldn_t_be_loaded":
    "No se pudieron cargar las unidades. {problem}",
  "admin.collections.unit_panels.choices_number_units_to_choose_from":
    "{choices, number} unidades para elegir.",
  "admin.collections.unit_panels.choices_number_units_match":
    "{choices, number} unidades coinciden.",
  "admin.collections.unit_panels.the_top_level_filed_in_nothing":
    "El nivel superior (sin archivar en nada)",
  "admin.collections.unit_panels.not_moved_problem": "No se movió. {problem}",
  "admin.collections.queries.fonds": "Fondo",
  "admin.collections.queries.series": "Serie",
  "admin.collections.queries.collection": "Colección",
  "admin.collections.queries.file": "Expediente",
  "admin.collections.queries.item": "Objeto",
  "admin.collections.queries.more_than_2_000_parts": "más de 2,000 partes",
  "admin.collections.queries.n_parts": "{parts, plural, one {# parte} other {# partes}}",
  "admin.collections.queries.more_than_2_000_units_and": "Más de 2,000 unidades y objetos",
  "admin.collections.queries.nothing_yet": "Nada todavía",
  "admin.collections.queries.n_units": "{units, plural, one {# unidad} other {# unidades}}",
  "admin.collections.queries.n_items": "{items, plural, one {# objeto} other {# objetos}}",
  "admin.components.auth_layout.oculus": "Oculus",
  "admin.deaccessions.deaccessions.deaccessions": "Bajas",
  "admin.deaccessions.deaccessions.deaccessions_completed_in_a_year": "Bajas completadas en un año",
  "admin.deaccessions.deaccessions.year": "Año",
  "admin.deaccessions.deaccessions.download_it_as_a_pdf": "Descargarlo como PDF",
  "admin.deaccessions.deaccessions.give_the_year_as_four": "Indique el año con cuatro dígitos.",
  "admin.deaccessions.deaccessions.records_leaving_the_collection_proposed":
    "Registros que salen de la colección: propuestos, decididos por una segunda persona o por la junta, con su disposición final y completados. No se elimina nada; los registros de una baja completada no se vuelven a publicar nunca.",
  "admin.deaccessions.deaccessions.loading_deaccessions": "Cargando bajas…",
  "admin.deaccessions.deaccessions.no_deaccessions_yet": "Todavía no hay bajas.",
  "admin.deaccessions.deaccessions.deaccessions_newest_first": "Bajas, las más recientes primero",
  "admin.deaccessions.deaccessions.number": "Número",
  "admin.deaccessions.deaccessions.status": "Estado",
  "admin.deaccessions.deaccessions.reason": "Motivo",
  "admin.deaccessions.deaccessions.proposed": "Propuesta",
  "admin.deaccessions.deaccessions.records": "Registros",
  "admin.deaccessions.deaccessions.download_the_year_report_as_a":
    "Descargar el informe de {year} como hoja de cálculo (CSV)",
  "admin.deaccessions.deaccessions.propose_a_deaccession": "Proponer una baja",
  "admin.deaccessions.deaccessions.the_deaccessions_couldn_t_be_loaded":
    "No se pudieron cargar las bajas. {problem}",
  "admin.deaccessions.deaccessions.n_records":
    "{count, plural, one {# registro} other {# registros}}",
  "admin.deaccessions.deaccession_screen.propose_a_deaccession": "Proponer una baja",
  "admin.deaccessions.deaccession_screen.records_that_should_leave_the":
    "Registros que deberían salir de la colección, y por qué. Otra persona decide.",
  "admin.deaccessions.deaccession_screen.back_to_deaccessions": "Volver a Bajas",
  "admin.deaccessions.deaccession_screen.a_record_is_on_an":
    "Un registro está en un préstamo acordado o en una exposición planificada o instalada: no se puede aprobar hasta que eso termine.",
  "admin.deaccessions.deaccession_screen.a_record_s_deed_of":
    "La escritura de donación de un registro tiene restricciones. Alguien que puede leer las escrituras (relaciones con donantes) las revisa y aprueba.",
  "admin.deaccessions.deaccession_screen.withdraw_its_published_records_from":
    "Retire sus registros publicados de los sitios públicos antes de completarla.",
  "admin.deaccessions.deaccession_screen.deaccession_number": "Número de baja",
  "admin.deaccessions.deaccession_screen.reason": "Motivo",
  "admin.deaccessions.deaccession_screen.the_case_for_it": "Justificación",
  "admin.deaccessions.deaccession_screen.proposed_on_yyyy_mm_dd": "Propuesta el (YYYY-MM-DD)",
  "admin.deaccessions.deaccession_screen.the_donor": "El donante",
  "admin.deaccessions.deaccession_screen.told_on_yyyy_mm_dd": "Avisado el (YYYY-MM-DD)",
  "admin.deaccessions.deaccession_screen.notes": "Notas",
  "admin.deaccessions.deaccession_screen.records": "Registros",
  "admin.deaccessions.deaccession_screen.none_yet": "Todavía ninguno.",
  "admin.deaccessions.deaccession_screen.find_a_record_in_the": "Buscar un registro en el catálogo",
  "admin.deaccessions.deaccession_screen.parts_and_scans": "Partes y digitalizaciones",
  "admin.deaccessions.deaccession_screen.records_filed_under_these_records":
    "Registros archivados bajo estos registros, o digitalizaciones de ellos, que esta baja no nombra. Permanecen en la colección. Mientras alguno esté publicado o pendiente de revisión, no se puede aprobar ni completar: primero nómbrelo aquí (antes de la aprobación), retírelo o muévalo a otro lugar.",
  "admin.deaccessions.deaccession_screen.a_part_or_scan_is":
    "Una parte o digitalización está publicada o pendiente de revisión.",
  "admin.deaccessions.deaccession_screen.a_scan": "una digitalización",
  "admin.deaccessions.deaccession_screen.a_part": "una parte",
  "admin.deaccessions.deaccession_screen.the_decision": "La decisión",
  "admin.deaccessions.deaccession_screen.someone_other_than_the_one":
    "Alguien distinto de quien la propuso la aprueba, o registra la decisión de la junta.",
  "admin.deaccessions.deaccession_screen.approved_by": "Aprobada por",
  "admin.deaccessions.deaccession_screen.the_board_decided_on_yyyy":
    "La junta decidió el (YYYY-MM-DD)",
  "admin.deaccessions.deaccession_screen.minute_or_resolution": "Acta o resolución",
  "admin.deaccessions.deaccession_screen.note_on_the_decision": "Nota sobre la decisión",
  "admin.deaccessions.deaccession_screen.i_have_read_the_deed":
    "He leído las restricciones de la escritura",
  "admin.deaccessions.deaccession_screen.why_it_is_rejected_when":
    "Por qué se rechaza (al rechazar)",
  "admin.deaccessions.deaccession_screen.how_it_leaves": "Cómo sale",
  "admin.deaccessions.deaccession_screen.method": "Método",
  "admin.deaccessions.deaccession_screen.recipient": "Destinatario",
  "admin.deaccessions.deaccession_screen.proceeds_sale_or_exchange":
    "Ingresos obtenidos (venta o intercambio)",
  "admin.deaccessions.deaccession_screen.restricted_to_acquisitions_or_the":
    "Restringidos a adquisiciones o al cuidado de la colección.",
  "admin.deaccessions.deaccession_screen.currency_usd": "Moneda (USD)",
  "admin.deaccessions.deaccession_screen.fund": "Fondo",
  "admin.deaccessions.deaccession_screen.left_on_yyyy_mm_dd": "Salió el (YYYY-MM-DD)",
  "admin.deaccessions.deaccession_screen.note_on_the_disposal": "Nota sobre la disposición final",
  "admin.deaccessions.deaccession_screen.deaccession_not_found": "No se encontró la baja",
  "admin.deaccessions.deaccession_screen.there_is_no_such_deaccession":
    "No existe esa baja, o nombra un registro que usted no puede abrir.",
  "admin.deaccessions.deaccession_screen.loading": "Cargando…",
  "admin.deaccessions.deaccession_screen.waiting_for_review": "pendiente de revisión",
  "admin.deaccessions.deaccession_screen.saved": "Guardado.",
  "admin.deaccessions.deaccession_screen.someone_else_saved_this_deaccession_since":
    "Otra persona guardó esta baja después de que usted la abrió. Vuelva a cargarla para ver sus cambios.",
  "admin.deaccessions.deaccession_screen.not_saved_problem": "No se guardó. {problem}",
  "admin.deaccessions.deaccession_screen.deaccession_number_2": "Baja {number}",
  "admin.deaccessions.deaccession_screen.state_version_version": "{state} · versión {version}",
  "admin.deaccessions.deaccession_screen.remove_id": "Quitar {id}",
  "admin.deaccessions.deaccession_screen.add": "Agregar",
  "admin.deaccessions.deaccession_screen.title_what_of_under_id_workflow":
    "{title} ({what} de {underId}, {workflowState})",
  "admin.deaccessions.deaccession_screen.and_parts_not_shown_more_that":
    "Y {partsNotShown} más que usted no puede ver o que no caben aquí.",
  "admin.deaccessions.deaccession_screen.me_as_the_second_person": "Yo, como segunda persona",
  "admin.deaccessions.deaccession_screen.the_board_i_record_its_decision":
    "La junta (yo registro su decisión)",
  "admin.deaccessions.deaccession_screen.not_yet": "Todavía no",
  "admin.deaccessions.deaccession_screen.yes_they_allow_this": "Sí, lo permiten",
  "admin.deaccessions.deaccession_screen.not_decided_yet": "Aún sin decidir",
  "admin.deaccessions.deaccession_screen.saving": "Guardando…",
  "admin.deaccessions.deaccession_screen.propose": "Proponer",
  "admin.deaccessions.deaccession_screen.save": "Guardar",
  "admin.deaccessions.deaccession_screen.approve": "Aprobar",
  "admin.deaccessions.deaccession_screen.reject": "Rechazar",
  "admin.deaccessions.deaccession_screen.complete_it_has_left_the_collection":
    "Completar: ya salió de la colección",
  "admin.deaccessions.deaccession_screen.cancel_the_deaccession": "Cancelar la baja",
  "admin.deaccessions.queries.outside_the_collecting_scope":
    "Fuera del alcance de la política de colecciones",
  "admin.deaccessions.queries.a_duplicate": "Un duplicado",
  "admin.deaccessions.queries.poor_condition_beyond_repair":
    "Mal estado sin posibilidad de reparación",
  "admin.deaccessions.queries.hazardous": "Peligroso",
  "admin.deaccessions.queries.lacks_provenance": "Carece de procedencia",
  "admin.deaccessions.queries.repatriation": "Repatriación",
  "admin.deaccessions.queries.returned_to_its_owner": "Devuelto a su propietario",
  "admin.deaccessions.queries.lost_or_stolen": "Perdido o robado",
  "admin.deaccessions.queries.better_cared_for_elsewhere": "Mejor cuidado en otro lugar",
  "admin.deaccessions.queries.a_legal_requirement": "Un requisito legal",
  "admin.deaccessions.queries.other": "Otro",
  "admin.deaccessions.queries.transfer_to_another_institution": "Transferencia a otra institución",
  "admin.deaccessions.queries.return_to_the_donor": "Devolución al donante",
  "admin.deaccessions.queries.return_to_the_owner": "Devolución al propietario",
  "admin.deaccessions.queries.exchange": "Intercambio",
  "admin.deaccessions.queries.sale": "Venta",
  "admin.deaccessions.queries.destruction": "Destrucción",
  "admin.deaccessions.queries.recycling": "Reciclaje",
  "admin.deaccessions.queries.lost": "Perdido",
  "admin.deaccessions.queries.stolen": "Robado",
  "admin.deaccessions.queries.proposed": "Propuesta",
  "admin.deaccessions.queries.approved": "Aprobada",
  "admin.deaccessions.queries.rejected": "Rechazada",
  "admin.deaccessions.queries.cancelled": "Cancelada",
  "admin.deaccessions.queries.completed": "Completada",
  "admin.deaccessions.queries.the_donor_needn_t_be_told": "No es necesario avisar al donante",
  "admin.deaccessions.queries.the_donor_is_to_be_told": "Hay que avisar al donante",
  "admin.deaccessions.queries.the_donor_was_told": "Se avisó al donante",
  "admin.deeds.deed_templates.deed_of_gift_templates": "Plantillas de escritura de donación",
  "admin.deeds.deed_templates.only_system_managers_and_donor":
    "Solo los administradores del sistema y relaciones con donantes pueden trabajar con las plantillas de escritura de donación.",
  "admin.deeds.deed_templates.the_forms_donors_fill_in":
    "Los formularios que los donantes llenan y firman. Los modelos iniciales vienen como borradores: copie uno, haga que su abogado revise la redacción y luego apruebe el suyo.",
  "admin.deeds.deed_templates.new_blank_template": "Nueva plantilla en blanco",
  "admin.deeds.deed_templates.or_copy_a_starter": "O copie un modelo inicial",
  "admin.deeds.deed_templates.copy_this_starter": "Copiar este modelo inicial",
  "admin.deeds.deed_templates.loading": "Cargando…",
  "admin.deeds.deed_templates.no_templates_yet": "Todavía no hay plantillas.",
  "admin.deeds.deed_templates.template": "Plantilla",
  "admin.deeds.deed_templates.language": "Idioma",
  "admin.deeds.deed_templates.status": "Estado",
  "admin.deeds.deed_templates.version": "Versión",
  "admin.deeds.deed_templates.deed_of_gift_template": "Plantilla de escritura de donación",
  "admin.deeds.deed_templates.there_is_no_such_template": "No existe esa plantilla.",
  "admin.deeds.deed_templates.untitled_template": "Plantilla sin título",
  "admin.deeds.deed_templates.all_templates": "Todas las plantillas",
  "admin.deeds.deed_templates.this_template_is_retired_it":
    "Esta plantilla está fuera de uso: se puede leer y copiar, pero no cambiar.",
  "admin.deeds.deed_templates.title": "Título",
  "admin.deeds.deed_templates.a_language_tag_such_as":
    "Una etiqueta de idioma, como en, es o es-MX.",
  "admin.deeds.deed_templates.paper_only_no_electronic_signatures":
    "Solo en papel (sin firmas electrónicas)",
  "admin.deeds.deed_templates.saving_and_approval": "Guardado y aprobación",
  "admin.deeds.deed_templates.saving": "Guardando…",
  "admin.deeds.deed_templates.save_draft": "Guardar borrador",
  "admin.deeds.deed_templates.can_t_be_saved": "No se puede guardar",
  "admin.deeds.deed_templates.save_the_draft_to_see":
    "Guarde el borrador para ver qué impide la aprobación.",
  "admin.deeds.deed_templates.before_it_can_be_approved": "Antes de poder aprobarla",
  "admin.deeds.deed_templates.nothing_stops_approval": "Nada impide la aprobación.",
  "admin.deeds.deed_templates.approve_this_version": "Aprobar esta versión",
  "admin.deeds.deed_templates.retire": "Dejar fuera de uso",
  "admin.deeds.deed_templates.move_section_up": "Subir la sección",
  "admin.deeds.deed_templates.move_section_down": "Bajar la sección",
  "admin.deeds.deed_templates.remove_section": "Quitar la sección",
  "admin.deeds.deed_templates.section_title": "Título de la sección",
  "admin.deeds.deed_templates.staff_only_filled_in_by":
    "Solo para el personal (la llena el personal, nunca se muestra al donante)",
  "admin.deeds.deed_templates.no_blocks_yet": "Todavía no hay bloques.",
  "admin.deeds.deed_templates.move_up": "Subir",
  "admin.deeds.deed_templates.move_down": "Bajar",
  "admin.deeds.deed_templates.remove": "Quitar",
  "admin.deeds.deed_templates.new_block": "Nuevo bloque",
  "admin.deeds.deed_templates.wording": "Redacción",
  "admin.deeds.deed_templates.plain_text_merge_fields_like":
    "Texto simple. Los campos combinados como '{{'donor.name'}}' se llenan para cada donante.",
  "admin.deeds.deed_templates.merge_field": "Campo combinado",
  "admin.deeds.deed_templates.insert": "Insertar",
  "admin.deeds.deed_templates.label": "Etiqueta",
  "admin.deeds.deed_templates.required": "Obligatorio",
  "admin.deeds.deed_templates.choices": "Opciones",
  "admin.deeds.deed_templates.who_signs": "Quién firma",
  "admin.deeds.deed_templates.they_may_type_their_name":
    "Puede escribir su nombre en lugar de dibujarlo",
  "admin.deeds.deed_templates.fills_the_accession_s_field": "Llena el campo del ingreso (opcional)",
  "admin.deeds.deed_templates.show_only_if_an_earlier":
    "Mostrar solo si se respondió una opción anterior (opcional)",
  "admin.deeds.deed_templates.show_when_the_answer_is":
    "Mostrar cuando la respuesta NO sea una de las opciones marcadas",
  "admin.deeds.deed_templates.new_deed_of_gift": "Nueva escritura de donación",
  "admin.deeds.deed_templates.about_you": "Sobre usted",
  "admin.deeds.deed_templates.to_approve_or_retire_a_template":
    "Para aprobar o dejar fuera de uso una plantilla",
  "admin.deeds.deed_templates.someone_else_saved_this_template_since":
    "Otra persona guardó esta plantilla después de que usted la abrió. Vuelva a cargarla y haga de nuevo sus cambios.",
  "admin.deeds.deed_templates.the_template_can_t_be_saved":
    "La plantilla no se puede guardar así: vea abajo qué está mal.",
  "admin.deeds.deed_templates.donors_are_sent_version_approved_version":
    "a los donantes se les envía la versión {approvedVersion}",
  "admin.deeds.deed_templates.status_version_version_what": "{status} · versión {version}{what}",
  "admin.deeds.deed_templates.new_section": "Nueva sección",
  "admin.deeds.deed_templates.add_a_section": "Agregar una sección",
  "admin.deeds.deed_templates.section_index": "Sección {index}",
  "admin.deeds.deed_templates.blocks_of_name_in_order_drag":
    "Bloques de {name}, en orden (arrastre para reordenar)",
  "admin.deeds.deed_templates.drag_item": "Arrastrar {item}",
  "admin.deeds.deed_templates.add_block": "Agregar bloque",
  "admin.deeds.deed_templates.type_block_settings": "Configuración del bloque {type}",
  "admin.deeds.deed_templates.choice_value": "Opción {value}",
  "admin.deeds.deed_templates.remove_choice_value": "Quitar la opción {value}",
  "admin.deeds.deed_templates.new_choice": "Nueva opción",
  "admin.deeds.deed_templates.add_a_choice": "Agregar una opción",
  "admin.deeds.deed_templates.none": "Ninguno",
  "admin.deeds.deed_templates.always_show": "Mostrar siempre",
  "admin.deeds.model.heading": "Encabezado",
  "admin.deeds.model.text": "Texto",
  "admin.deeds.model.short_answer": "Respuesta corta",
  "admin.deeds.model.long_answer": "Respuesta larga",
  "admin.deeds.model.name": "Nombre",
  "admin.deeds.model.email": "Correo electrónico",
  "admin.deeds.model.phone": "Teléfono",
  "admin.deeds.model.address": "Dirección",
  "admin.deeds.model.date": "Fecha",
  "admin.deeds.model.choose_one": "Elegir una",
  "admin.deeds.model.choose_any": "Elegir varias",
  "admin.deeds.model.agreement_checkbox": "Casilla de aceptación",
  "admin.deeds.model.item_list": "Lista de objetos",
  "admin.deeds.model.file_or_photo": "Archivo o foto",
  "admin.deeds.model.initials": "Iniciales",
  "admin.deeds.model.signature": "Firma",
  "admin.deeds.model.page_break": "Salto de página",
  "admin.deeds.model.organization_s_name": "Nombre de la organización",
  "admin.deeds.model.organization_s_address": "Dirección de la organización",
  "admin.deeds.model.organization_s_email": "Correo electrónico de la organización",
  "admin.deeds.model.organization_s_phone": "Teléfono de la organización",
  "admin.deeds.model.site_s_name": "Nombre del sitio",
  "admin.deeds.model.donor_s_name": "Nombre del donante",
  "admin.deeds.model.donor_s_address": "Dirección del donante",
  "admin.deeds.model.donor_s_email": "Correo electrónico del donante",
  "admin.deeds.model.donor_s_phone": "Teléfono del donante",
  "admin.deeds.model.date_of_the_gift": "Fecha de la donación",
  "admin.deeds.model.description_of_the_gift": "Descripción de la donación",
  "admin.deeds.model.accession_number_staff_only_sections":
    "Número de ingreso (secciones solo para el personal)",
  "admin.deeds.model.representative_s_name": "Nombre del representante",
  "admin.deeds.model.representative_s_title": "Cargo del representante",
  "admin.deeds.model.today_s_date": "Fecha de hoy",
  "admin.deeds.model.donor": "Donante",
  "admin.deeds.model.second_donor": "Segundo donante",
  "admin.deeds.model.executor_or_administrator": "Albacea o administrador",
  "admin.deeds.model.authorized_officer": "Funcionario autorizado",
  "admin.deeds.model.interviewer": "Entrevistador",
  "admin.deeds.model.for_the_organization": "Por la organización",
  "admin.deeds.model.description": "Descripción",
  "admin.deeds.model.format": "Formato",
  "admin.deeds.model.quantity": "Cantidad",
  "admin.deeds.model.condition": "Estado de conservación",
  "admin.deeds.model.notes": "Notas",
  "admin.deeds.model.what_was_given": "Lo que se donó",
  "admin.deeds.model.access_restriction": "Restricción de acceso",
  "admin.deeds.model.closed_until": "Cerrado hasta",
  "admin.deeds.model.rights": "Derechos",
  "admin.deeds.model.items_not_kept": "Objetos no conservados",
  "admin.deeds.model.draft": "Borrador",
  "admin.deeds.model.approved": "Aprobada",
  "admin.deeds.model.retired": "Fuera de uso",
  "admin.deeds.model.new_heading": "Nuevo encabezado",
  "admin.deeds.model.new_wording": "Nueva redacción.",
  "admin.deeds.model.first_choice": "Primera opción",
  "admin.deeds.model.second_choice": "Segunda opción",
  "admin.deeds.model.section_next": "Sección {next}",
  "admin.deeds.model.block_next": "bloque {next}",
  "admin.events.record_events.add_an_event": "Agregar un acontecimiento",
  "admin.events.record_events.what_happened": "Qué ocurrió",
  "admin.events.record_events.name_for_it": "Nombre que se le da",
  "admin.events.record_events.for_example_pest_inspection": "Por ejemplo, «Inspección de plagas».",
  "admin.events.record_events.day_it_happened": "Día en que ocurrió",
  "admin.events.record_events.yyyy_mm_dd_not_after": "YYYY-MM-DD, no posterior a hoy.",
  "admin.events.record_events.who_did_it_in_words": "Quién lo hizo (en palabras)",
  "admin.events.record_events.or_find_a_person_or":
    "O busque abajo una persona u organización en el catálogo.",
  "admin.events.record_events.find_who_did_it_in": "Buscar en el catálogo quién lo hizo",
  "admin.events.record_events.change": "Cambiar",
  "admin.events.record_events.outcome": "Resultado",
  "admin.events.record_events.one_line_for_example_moved":
    "Una línea, por ejemplo «Trasladado a 3 cajas libres de ácido».",
  "admin.events.record_events.note": "Nota",
  "admin.events.record_events.puts_right_an_earlier_event": "Corrige un acontecimiento anterior",
  "admin.events.record_events.events_are_never_changed_to":
    "Los acontecimientos nunca se cambian. Para corregir uno, agregue aquí el acontecimiento correcto e indique cuál corrige.",
  "admin.events.record_events.add_the_event": "Agregar el acontecimiento",
  "admin.events.record_events.cancel": "Cancelar",
  "admin.events.record_events.events": "Acontecimientos",
  "admin.events.record_events.what_was_done_to_it":
    "Qué se le hizo y cuándo: procesamiento, cambio de embalaje, digitalización, conservación y más. Solo para el personal.",
  "admin.events.record_events.no_events_recorded_yet":
    "Todavía no hay acontecimientos registrados.",
  "admin.events.record_events.by_you": " por usted",
  "admin.events.record_events.event_added": "Acontecimiento agregado.",
  "admin.events.record_events.processed": "Procesado",
  "admin.events.record_events.rehoused": "Cambio de embalaje",
  "admin.events.record_events.digitized": "Digitalizado",
  "admin.events.record_events.conserved": "Conservado",
  "admin.events.record_events.appraised": "Valorado archivísticamente",
  "admin.events.record_events.restrictions_reviewed": "Restricciones revisadas",
  "admin.events.record_events.cataloged": "Catalogado",
  "admin.events.record_events.other_name_it": "Otro (indique cuál)",
  "admin.events.record_events.other": "Otro",
  "admin.events.record_events.choose": "Elegir",
  "admin.events.record_events.who_did_it_name": "Quién lo hizo: {name}",
  "admin.events.record_events.no_a_new_event": "No, es un acontecimiento nuevo",
  "admin.events.record_events.a_person_or_organization": "Una persona u organización",
  "admin.events.record_events.by": "por",
  "admin.events.record_events.by_by": "por {by}",
  "admin.events.record_events.put_right_by_a_later_event":
    "(corregido por un acontecimiento posterior)",
  "admin.events.record_events.puts_right_target_on": "Corrige: {target}, {on}",
  "admin.events.record_events.written_down_recorded_at_what": "Anotado {recordedAt}{what}",
  "admin.exhibitions.exhibitions.exhibitions": "Exposiciones",
  "admin.exhibitions.exhibitions.also_shown_elsewhere": "También se muestra en otros lugares",
  "admin.exhibitions.exhibitions.exhibitions_in_the_building_and":
    "Exposiciones en el edificio y en otras sedes, con los objetos expuestos, dónde estuvo cada uno y cuándo. El registro de cada objeto enumera las exposiciones en las que estuvo.",
  "admin.exhibitions.exhibitions.loading_exhibitions": "Cargando exposiciones…",
  "admin.exhibitions.exhibitions.no_exhibitions_yet": "Todavía no hay exposiciones.",
  "admin.exhibitions.exhibitions.exhibitions_newest_first":
    "Exposiciones, las más recientes primero",
  "admin.exhibitions.exhibitions.title": "Título",
  "admin.exhibitions.exhibitions.type": "Tipo",
  "admin.exhibitions.exhibitions.status": "Estado",
  "admin.exhibitions.exhibitions.dates": "Fechas",
  "admin.exhibitions.exhibitions.objects": "Objetos",
  "admin.exhibitions.exhibitions.exhibition_history": "Historial de exposiciones",
  "admin.exhibitions.exhibitions.no_dates_yet": "Todavía sin fechas",
  "admin.exhibitions.exhibitions.opens_on_to_closes_on": "{opensOn} a {closesOn}",
  "admin.exhibitions.exhibitions.n_objects": "{count, plural, one {# objeto} other {# objetos}}",
  "admin.exhibitions.exhibitions.new_exhibition": "Nueva exposición",
  "admin.exhibitions.exhibitions.the_exhibitions_couldn_t_be_loaded":
    "No se pudieron cargar las exposiciones. {problem}",
  "admin.exhibitions.exhibition_screen.new_exhibition": "Nueva exposición",
  "admin.exhibitions.exhibition_screen.an_exhibition_in_the_building":
    "Una exposición en el edificio o en otra sede, y los objetos que muestra.",
  "admin.exhibitions.exhibition_screen.back_to_exhibitions": "Volver a Exposiciones",
  "admin.exhibitions.exhibition_screen.also_shown_at_the_same":
    "También se muestra al mismo tiempo en:",
  "admin.exhibitions.exhibition_screen.exhibition_number": "Número de exposición",
  "admin.exhibitions.exhibition_screen.title": "Título",
  "admin.exhibitions.exhibition_screen.type": "Tipo",
  "admin.exhibitions.exhibition_screen.status": "Estado",
  "admin.exhibitions.exhibition_screen.venue": "Sede",
  "admin.exhibitions.exhibition_screen.leave_empty_for_your_own":
    "Déjelo vacío para su propio edificio.",
  "admin.exhibitions.exhibition_screen.gallery": "Galería",
  "admin.exhibitions.exhibition_screen.opens_yyyy_mm_dd": "Abre (YYYY-MM-DD)",
  "admin.exhibitions.exhibition_screen.closes_yyyy_mm_dd": "Cierra (YYYY-MM-DD)",
  "admin.exhibitions.exhibition_screen.online_exhibit": "Exhibición en línea",
  "admin.exhibitions.exhibition_screen.a_page_on_your_sites":
    "Una página de sus sitios (/exhibits/railroads) o una dirección web.",
  "admin.exhibitions.exhibition_screen.notes": "Notas",
  "admin.exhibitions.exhibition_screen.where_the_objects_go_when":
    "Adónde van los objetos al instalarse",
  "admin.exhibitions.exhibition_screen.curators": "Curadores",
  "admin.exhibitions.exhibition_screen.none_listed": "No hay ninguno en la lista.",
  "admin.exhibitions.exhibition_screen.find_a_curator_in_the": "Buscar un curador en el catálogo",
  "admin.exhibitions.exhibition_screen.objects_shown": "Objetos expuestos",
  "admin.exhibitions.exhibition_screen.none_yet": "Todavía ninguno.",
  "admin.exhibitions.exhibition_screen.find_an_object_in_the": "Buscar un objeto en el catálogo",
  "admin.exhibitions.exhibition_screen.saving": "Guardando…",
  "admin.exhibitions.exhibition_screen.make_the_exhibition": "Crear la exposición",
  "admin.exhibitions.exhibition_screen.save": "Guardar",
  "admin.exhibitions.exhibition_screen.install_move_the_objects_there":
    "Instalar: trasladar los objetos allí",
  "admin.exhibitions.exhibition_screen.close_move_the_objects_back":
    "Clausurar: devolver los objetos",
  "admin.exhibitions.exhibition_screen.exhibition_not_found": "No se encontró la exposición",
  "admin.exhibitions.exhibition_screen.there_is_no_such_exhibition":
    "No existe esa exposición, o nombra un registro que usted no puede abrir.",
  "admin.exhibitions.exhibition_screen.loading": "Cargando…",
  "admin.exhibitions.exhibition_screen.section": "Sección",
  "admin.exhibitions.exhibition_screen.case_or_wall": "Vitrina o pared",
  "admin.exhibitions.exhibition_screen.position": "Posición",
  "admin.exhibitions.exhibition_screen.on_display_from_yyyy_mm_dd":
    "En exhibición desde (YYYY-MM-DD)",
  "admin.exhibitions.exhibition_screen.on_display_until_yyyy_mm_dd":
    "En exhibición hasta (YYYY-MM-DD)",
  "admin.exhibitions.exhibition_screen.note": "Nota",
  "admin.exhibitions.exhibition_screen.installed": "Instalada",
  "admin.exhibitions.exhibition_screen.closed": "Clausurada",
  "admin.exhibitions.exhibition_screen.objects_moved":
    "{count, plural, one {objeto trasladado} other {objetos trasladados}}",
  "admin.exhibitions.exhibition_screen.left_where_they_were_left_out":
    "se quedaron donde estaban: {leftOut}",
  "admin.exhibitions.exhibition_screen.nothing_moved_problem": "No se movió nada. {problem}",
  "admin.exhibitions.exhibition_screen.saved": "Guardado.",
  "admin.exhibitions.exhibition_screen.someone_else_saved_this_exhibition_since":
    "Otra persona guardó esta exposición después de que usted la abrió. Vuelva a cargarla para ver sus cambios.",
  "admin.exhibitions.exhibition_screen.not_saved_problem": "No se guardó. {problem}",
  "admin.exhibitions.exhibition_screen.number_version_version": "{number} · versión {version}",
  "admin.exhibitions.exhibition_screen.record_id_in_title_number":
    "{recordId} en {title} ({number})",
  "admin.exhibitions.exhibition_screen.not_chosen_yet": "Todavía sin elegir",
  "admin.exhibitions.exhibition_screen.remove_id": "Quitar {id}",
  "admin.exhibitions.exhibition_screen.add": "Agregar",
  "admin.exhibitions.exhibition_screen.take_record_id_off_the_exhibition":
    "Quitar {recordId} de la exposición",
  "admin.exhibitions.queries.permanent": "Permanente",
  "admin.exhibitions.queries.temporary": "Temporal",
  "admin.exhibitions.queries.travelling": "Itinerante",
  "admin.exhibitions.queries.planned": "Planificada",
  "admin.exhibitions.queries.installed": "Instalada",
  "admin.exhibitions.queries.closed": "Clausurada",
  "admin.exhibitions.queries.cancelled": "Cancelada",
  "admin.icons.icon_picker.no_icon_chosen_the_name":
    "No se eligió ningún icono: el nombre lo decide.",
  "admin.icons.icon_picker.use_the_default": "Usar el predeterminado",
  "admin.icons.icon_picker.search_icons": "Buscar iconos",
  "admin.icons.icon_picker.category": "Categoría",
  "admin.icons.icon_picker.no_icon_matches": "Ningún icono coincide.",
  "admin.icons.icon_picker.icons": "Iconos",
  "admin.icons.icon_picker.icon_props": "Icono: {props}",
  "admin.icons.icon_picker.all_categories": "Todas las categorías",
  "admin.icons.icon_picker.showing_shown_of_shown_number_search":
    "Se muestran {SHOWN} de {shown, number}: busque o elija una categoría para acotar la lista.",
  "admin.loans.loan_nav.loans": "Préstamos",
  "admin.loans.loan_nav.loan_book": "Libro de préstamos",
  "admin.loans.loan_nav.overdue": "Vencidos",
  "admin.loans.loan_nav.unexplained_moves": "Traslados sin explicación",
  "admin.loans.loans.loan_screens": "Pantallas de préstamos",
  "admin.loans.loans.loan_book": "Libro de préstamos",
  "admin.loans.loans.overdue": "Vencidos",
  "admin.loans.loans.unexplained_moves": "Traslados sin explicación",
  "admin.loans.loans.loans": "Préstamos",
  "admin.loans.loans.objects_borrowed_from_others_and":
    "Objetos recibidos en préstamo de otros y prestados a otros. Un préstamo termina cuando todos sus objetos están liquidados.",
  "admin.loans.loans.filter_loans": "Filtrar préstamos",
  "admin.loans.loans.number_or_purpose": "Número o propósito",
  "admin.loans.loans.where_it_stands": "Situación",
  "admin.loans.loans.loading": "Cargando…",
  "admin.loans.loans.no_loans_yet": "Todavía no hay préstamos.",
  "admin.loans.loans.no_loans_match_these_filters": "Ningún préstamo coincide con estos filtros.",
  "admin.loans.loans.loans_by_number": "Préstamos, por número",
  "admin.loans.loans.loan": "Préstamo",
  "admin.loans.loans.direction": "Dirección",
  "admin.loans.loans.period": "Período",
  "admin.loans.loans.items": "Objetos",
  "admin.loans.loans.restricted_view": "Vista restringida",
  "admin.loans.loans.a_record_you_can_t": "Un registro que usted no puede abrir",
  "admin.loans.loans.an_item_moved_after_its":
    "Un objeto se movió después de que se enlazara su traslado final, en un traslado que ningún préstamo explica.",
  "admin.loans.loans.overdue_loans": "Préstamos vencidos",
  "admin.loans.loans.agreed_loans_past_their_end":
    "Préstamos acordados que pasaron su fecha final con algo sin liquidar, y los traslados que ningún préstamo explica, que pueden ser la causa.",
  "admin.loans.loans.nothing_is_overdue": "No hay nada vencido.",
  "admin.loans.loans.overdue_loans_and_what_is":
    "Préstamos vencidos y lo que aún se debe de cada uno",
  "admin.loans.loans.due": "Vence",
  "admin.loans.loans.not_settled": "Sin liquidar",
  "admin.loans.loans.moves_no_loan_explains": "Traslados que ningún préstamo explica",
  "admin.loans.loans.every_departure_arrival_and_loan":
    "Cada salida, llegada y préstamo concedido tiene un préstamo.",
  "admin.loans.loans.arrivals_departures_and_loans_out":
    "Llegadas, salidas y préstamos concedidos que ningún préstamo justifica. Enlace cada uno a su préstamo, o anote el préstamo al que pertenece.",
  "admin.loans.loans.none": "Ninguno.",
  "admin.loans.loans.record": "Registro",
  "admin.loans.loans.what_happened": "Qué ocurrió",
  "admin.loans.loans.on": "Fecha",
  "admin.loans.loans.you_can_t_see_loans_you":
    "No puede ver los préstamos: necesita poder ver los registros de un sitio.",
  "admin.loans.loans.any": "Cualquiera",
  "admin.loans.loans.begin_on_to_end_on": "{beginOn} a {endOn}",
  "admin.loans.loans.n_items": "{items, plural, one {# objeto} other {# objetos}}",
  "admin.loans.loans.unsettled_number_not_settled": "{unsettled, number} sin liquidar",
  "admin.loans.loans.was_due_end_on": "venció {endOn}",
  "admin.loans.loans.n_problems_with_its_links_open":
    "{problems, plural, one {# problema} other {# problemas}} con sus enlaces: ábralo para ver",
  "admin.loans.loans.n_moves_see_unexplained_moves":
    "{count, plural, one {# traslado} other {# traslados}}: vea Traslados sin explicación.",
  "admin.loans.loans.borrowed_records_that_left": "Registros recibidos en préstamo que salieron",
  "admin.loans.loans.sent_back_to_a_lender_with":
    "Devueltos a un prestador sin un préstamo recibido que nombre el traslado.",
  "admin.loans.loans.records_sent_out_with_no_loan": "Registros que salieron sin préstamo",
  "admin.loans.loans.a_loan_out_move_that_no":
    "Un traslado de préstamo concedido que ningún préstamo concedido nombra.",
  "admin.loans.loans.borrowed_records_that_arrived": "Registros recibidos en préstamo que llegaron",
  "admin.loans.loans.brought_into_our_care_in_a":
    "Ingresaron a nuestro cuidado en un traslado que ningún préstamo recibido nombra.",
  "admin.loans.loan_screen.loading": "Cargando…",
  "admin.loans.loan_screen.loan": "Préstamo",
  "admin.loans.loan_screen.there_is_no_such_loan":
    "No existe ese préstamo, o es uno que usted no puede ver.",
  "admin.loans.loan_screen.back_to_the_loan_book": "Volver al libro de préstamos",
  "admin.loans.loan_screen.items": "Objetos",
  "admin.loans.loan_screen.items_on_this_loan_and":
    "Objetos de este préstamo y la situación de cada uno",
  "admin.loans.loan_screen.record": "Registro",
  "admin.loans.loan_screen.lender_number": "Número del prestador {number}",
  "admin.loans.loan_screen.where_it_stands": "Situación",
  "admin.loans.loan_screen.moves": "Traslados",
  "admin.loans.loan_screen.action": "Acción",
  "admin.loans.loan_screen.it_moved_again_after_its":
    "Se movió de nuevo después de que se enlazara su traslado final, en un traslado que ningún préstamo explica.",
  "admin.loans.loan_screen.its_due_date_in_the":
    "Su fecha de vencimiento en el registro de traslados difiere de la fecha final del préstamo.",
  "admin.loans.loan_screen.none_yet": "Todavía ninguno",
  "admin.loans.loan_screen.continues": "Continuación del préstamo {number}",
  "admin.loans.loan_screen.continues_unseen": "Continuación de un préstamo anterior",
  "admin.loans.loan_screen.continued": "Continuado por el préstamo {number}",
  "admin.loans.loan_screen.cancel": "Cancelar",
  "admin.loans.loan_screen.history": "Historial",
  "admin.loans.loan_screen.show_history": "Mostrar el historial",
  "admin.loans.loan_screen.saved_versions_oldest_first":
    "Versiones guardadas, las más antiguas primero",
  "admin.loans.loan_screen.a_record_you_can_t_open": "Un registro que usted no puede abrir",
  "admin.loans.loan_screen.period": "Período",
  "admin.loans.loan_screen.begin_on_to_end_on": "{beginOn} a {endOn}",
  "admin.loans.loan_screen.agreement": "Acuerdo",
  "admin.loans.loan_screen.status_since_status_on": "{status}, desde {statusOn}",
  "admin.loans.loan_screen.purpose": "Propósito",
  "admin.loans.loan_screen.lender": "Prestador",
  "admin.loans.loan_screen.borrower": "Prestatario",
  "admin.loans.loan_screen.valued_at": "Valorado en",
  "admin.loans.loan_screen.insurance": "Seguro",
  "admin.loans.loan_screen.terms": "Condiciones",
  "admin.loans.loan_screen.authorised_by": "Autorizado por",
  "admin.loans.loan_screen.note": "Nota",
  "admin.loans.loan_screen.due_back_due_back": "vence la devolución el {dueBack}",
  "admin.loans.loan_screen.out_with_the_borrower_what": "En poder del prestatario{what}",
  "admin.loans.loan_screen.here_borrowed": "Aquí, recibido en préstamo",
  "admin.loans.loan_screen.not_sent_yet": "Aún no enviado",
  "admin.loans.loan_screen.not_arrived_yet": "Aún no ha llegado",
  "admin.loans.loan_screen.someone_saved_this_loan_since_you":
    "Alguien guardó este préstamo después de que usted lo abrió. Vuelva a cargarlo e intente de nuevo.",
  "admin.loans.loan_screen.loan_number": "Préstamo {number}",
  "admin.loans.loan_screen.this_loan_no_longer_fits_the":
    "Este préstamo ya no concuerda con el registro de traslados ({problems, plural, one {# problema} other {# problemas}}): {problem}",
  "admin.loans.loan_screen.its_last_condition_check_says_it":
    "su última revisión de estado de conservación indica que no puede viajar",
  "admin.loans.loan_screen.its_last_condition_check_is_out":
    "su última revisión de estado de conservación está desactualizada",
  "admin.loans.loan_screen.it_has_no_condition_check":
    "no tiene revisión de estado de conservación",
  "admin.loans.loan_screen.never_sent": "no enviado nunca",
  "admin.loans.loan_screen.never_received": "no recibido nunca",
  "admin.loans.loan_screen.then_moved_on": "luego {movedOn}",
  "admin.loans.loan_screen.yes_mark_name_as_never": "Sí, marcar {name} como {never}",
  "admin.loans.loan_screen.mark_name_as_never": "Marcar {name} como {never}",
  "admin.loans.loan_screen.version_version_status_saved_saved_at":
    "Versión {version}: {status}, guardada el {savedAt}",
  "admin.loans.due.title": "Por vencer pronto",
  "admin.loans.due.lead":
    "Préstamos acordados con algo aún pendiente que vencen en los días que usted elija, o que ya vencieron.",
  "admin.loans.due.within": "Que vencen en los próximos",
  "admin.loans.due.none_sent": "No se envió ningún recordatorio.",
  "admin.loans.due.sent":
    "Recordatorio de {loans, plural, one {# préstamo} other {# préstamos}}: {people, plural, one {# correo va} other {# correos van}} camino al personal.",
  "admin.loans.due.left_out": "No incluidos",
  "admin.loans.due.empty": "No vence ninguna devolución en ese plazo.",
  "admin.loans.due.caption": "Préstamos por devolver, primero los más próximos",
  "admin.loans.due.remind_column": "Recordar",
  "admin.loans.due.owed": "Aún pendiente",
  "admin.loans.due.reminded": "Último recordatorio",
  "admin.loans.due.overdue": "Atrasado",
  "admin.loans.due.never": "Ninguno todavía",
  "admin.loans.due.remind_title": "Recordar al personal",
  "admin.loans.due.remind_lead":
    "Envía un correo a todos los que pueden modificar los préstamos que marque, con el número de cada préstamo, su fecha final y cuántos objetos están pendientes. No se envía nada al prestatario ni al prestador. Se recuerda un préstamo como máximo una vez por semana.",
  "admin.loans.due.note": "Una nota para agregar (opcional)",
  "admin.loans.due.send":
    "{count, plural, =0 {Enviar recordatorios} one {Enviar recordatorio de # préstamo} other {Enviar recordatorios de # préstamos}}",
  "admin.loans.due.no_mail":
    "Oculus no puede enviar recordatorios hasta que se configure el correo electrónico en Configuración del sistema.",
  "admin.loans.steps.title": "Siguientes pasos",
  "admin.loans.steps.stale":
    "Alguien guardó este préstamo después de que usted lo abrió. Vuelva a cargarlo e intente de nuevo.",
  "admin.loans.steps.agreement": "Imprimir el contrato de préstamo",
  "admin.loans.steps.send": "Enviar los objetos",
  "admin.loans.steps.receive": "Registrar la llegada de los objetos",
  "admin.loans.steps.intake": "Ver la recepción {number}",
  "admin.loans.steps.back": "Registrar la devolución de objetos",
  "admin.loans.steps.receipt": "Imprimir el recibo",
  "admin.loans.steps.signed": "Registrar el contrato firmado",
  "admin.loans.steps.signed_on": "Firmado el",
  "admin.loans.steps.authorised_by": "Autorizado por",
  "admin.loans.steps.authorised_help": "Quién aprobó este préstamo en nombre de su organización.",
  "admin.loans.steps.save_signed": "Marcar el préstamo como acordado",
  "admin.loans.steps.close_lead":
    "Todos los objetos están saldados. Cierre el préstamo cuando se cumplan sus condiciones.",
  "admin.loans.steps.close": "Cerrar el préstamo",
  "admin.loans.item.move_send": "Enviar {name}",
  "admin.loans.item.move_receive": "Registrar la llegada de {name}",
  "admin.loans.item.move_return": "Registrar la devolución de {name}",
  "admin.loans.item.keep": "Conservar {name} definitivamente",
  "admin.loans.item.keep_legend": "Conservar {name} definitivamente",
  "admin.loans.item.keep_none":
    "Ningún ingreso incluye todavía este objeto. Registre el ingreso en el que se donó o compró, incluyéndolo en él, y luego vuelva aquí.",
  "admin.loans.item.keep_log": "Ir a Ingresos",
  "admin.loans.item.keep_by": "¿Por cuál ingreso se conserva?",
  "admin.loans.item.keep_help":
    "Solo se muestran los ingresos que incluyen este objeto. Así queda saldado en este préstamo y deja de estar pendiente de devolución.",
  "admin.loans.item.keep_choice": "{number}, recibido el {day}",
  "admin.loans.item.keep_save": "Marcar {name} como conservado",
  "admin.loans.said.extended": "Guardado: este préstamo ahora vence el {day}.",
  "admin.loans.said.renewed": "Guardado: este préstamo continúa a partir del préstamo {number}.",
  "admin.loans.said.kept": "Guardado: {name} se conserva definitivamente.",
  "admin.loans.said.never_out": "Guardado: {name} quedó marcado como no enviado nunca.",
  "admin.loans.said.never_in": "Guardado: {name} quedó marcado como no recibido nunca.",
  "admin.loans.said.agreed": "Guardado: este préstamo quedó acordado.",
  "admin.loans.said.closed": "Guardado: este préstamo está cerrado.",
  "admin.loans.extend.title": "Extender este préstamo",
  "admin.loans.extend.lead":
    "Da a este préstamo una fecha final posterior. Todos los objetos que aún están fuera vencen en esa fecha, también en el registro de traslados.",
  "admin.loans.extend.ends": "El préstamo ahora vence",
  "admin.loans.extend.note": "Por qué y quién lo pidió",
  "admin.loans.extend.note_help": "Se conserva con el traslado de cada objeto.",
  "admin.loans.extend.save": "Extender el préstamo",
  "admin.loans.renew.title": "Renovar este préstamo",
  "admin.loans.renew.lead_out":
    "Crea un nuevo préstamo acordado al mismo prestatario que continúa este. Los objetos que marque siguen en su poder, con devolución en la nueva fecha final, y quedan saldados aquí.",
  "admin.loans.renew.lead_in":
    "Crea un nuevo préstamo acordado del mismo prestador que continúa este. Los objetos que marque pasan a él y quedan saldados aquí.",
  "admin.loans.renew.items": "¿Qué objetos se renuevan?",
  "admin.loans.renew.number": "Número del nuevo préstamo",
  "admin.loans.renew.number_help_out":
    "Este préstamo es el {number}. No puede haber dos préstamos concedidos con el mismo número.",
  "admin.loans.renew.number_help_in":
    "Este préstamo es el {number}. No puede haber dos préstamos recibidos con el mismo número.",
  "admin.loans.renew.begins": "El nuevo préstamo comienza",
  "admin.loans.renew.ends": "El nuevo préstamo termina",
  "admin.loans.renew.agreed_on": "Acordado el",
  "admin.loans.renew.amount": "Valorado en",
  "admin.loans.renew.currency": "Moneda",
  "admin.loans.renew.insurance": "Seguro",
  "admin.loans.renew.terms": "Condiciones",
  "admin.loans.renew.save": "Renovar el préstamo",
  "admin.loans.papers.not_permitted":
    "Solo las personas que pueden editar todos los registros de este préstamo pueden ver esto, porque nombra al prestatario o al prestador.",
  "admin.loans.papers.back_to_loan": "Volver al préstamo",
  "admin.loans.papers.signed_for":
    "Firmado por {name}: ______________________   Fecha: ____________",
  "admin.loans.papers.agreement": "Contrato de préstamo",
  "admin.loans.papers.agreement_out": "Contrato de préstamo: objetos prestados",
  "admin.loans.papers.agreement_in": "Contrato de préstamo: objetos recibidos en préstamo",
  "admin.loans.papers.print_agreement": "Imprimir el contrato",
  "admin.loans.papers.uses_starter":
    "Se usa el texto inicial. Haga que lo revisen antes de que alguien lo firme.",
  "admin.loans.papers.uses_own": "Se usa la versión {version} de su propio texto.",
  "admin.loans.papers.see_wording": "Ver el texto",
  "admin.loans.papers.sheet_meta": "{name}, préstamo {number}",
  "admin.loans.papers.receipt_meta":
    "{name}, préstamo {number}. {who}: {other}. Devolución el {day}.",
  "admin.loans.papers.borrower": "Prestatario",
  "admin.loans.papers.lender": "Prestador",
  "admin.loans.papers.version": "Versión {version}, guardada por {name} el {day}",
  "admin.loans.papers.items_lent": "Objetos de este préstamo",
  "admin.loans.papers.number": "Número",
  "admin.loans.papers.item": "Objeto",
  "admin.loans.papers.lender_number": "Número del prestador",
  "admin.loans.papers.receipt": "Recibo de préstamo",
  "admin.loans.papers.receipt_out": "Recibo de objetos en préstamo",
  "admin.loans.papers.receipt_in": "Recibo de objetos recibidos en préstamo",
  "admin.loans.papers.print_receipt": "Imprimir el recibo",
  "admin.loans.papers.checks_unread":
    "No se pudieron leer algunas revisiones de estado de conservación, así que sus casillas están vacías.",
  "admin.loans.papers.nothing_moved": "Todavía no se ha movido nada de este préstamo.",
  "admin.loans.papers.items_moved": "Qué se movió y su estado de conservación",
  "admin.loans.papers.left": "Salió el",
  "admin.loans.papers.earlier_loan": "En un préstamo anterior",
  "admin.loans.papers.arrived": "Llegó el",
  "admin.loans.papers.condition_then": "Estado de conservación entonces",
  "admin.loans.papers.went_back": "Regresó el",
  "admin.loans.papers.condition_back": "Estado de conservación al regresar",
  "admin.loans.papers.wording": "Texto del contrato de préstamo",
  "admin.loans.papers.wording_lead":
    "Lo que {name} pide firmar a prestatarios y prestadores. El contrato de cada préstamo se llena a partir de él.",
  "admin.loans.papers.wording_out": "Préstamos concedidos",
  "admin.loans.papers.wording_in": "Préstamos recibidos",
  "admin.loans.papers.starter_in_use": "Se usa el texto inicial.",
  "admin.loans.papers.wording_saved": "Guardado.",
  "admin.loans.papers.wording_label": "{title}: texto",
  "admin.loans.papers.save_wording": "Guardar el texto de {title}",
  "admin.loans.papers.not_legal_advice":
    "El texto inicial es un punto de partida, no asesoría legal. Pida a su propio asesor que lo lea antes de usarlo.",
  "admin.loans.papers.may_not_change":
    "Puede leer el texto. Para cambiarlo se necesita un rol que pueda publicar registros.",
  "admin.loans.papers.blanks": "Espacios en blanco que puede usar",
  "admin.loans.model.requested": "Solicitado",
  "admin.loans.model.agreed_nothing_moved_yet": "Acordado, nada se ha movido aún",
  "admin.loans.model.on_loan": "En préstamo",
  "admin.loans.model.partly_returned_something_is_still_owed":
    "Devuelto en parte: aún hay algo pendiente",
  "admin.loans.model.returned": "Devuelto",
  "admin.loans.model.kept_for_good": "Conservado definitivamente",
  "admin.loans.model.renewed": "Renovado",
  "admin.loans.model.declined": "Rechazado",
  "admin.loans.model.cancelled": "Cancelado",
  "admin.loans.model.closed": "Cerrado",
  "admin.loans.model.needs_checking": "Requiere revisión",
  "admin.loans.model.back_home": "De vuelta en casa",
  "admin.loans.model.gone_back_to_the_lender": "Devuelto al prestador",
  "admin.loans.model.marked_as_never_sent": "Marcado como no enviado nunca",
  "admin.loans.model.marked_as_never_received": "Marcado como no recibido nunca",
  "admin.loans.model.kept_by_an_accession": "Conservado mediante un ingreso",
  "admin.loans.model.continued_by_a_later_loan": "Continuado en un préstamo posterior",
  "admin.loans.model.sent_out_on_loan": "Enviado en préstamo",
  "admin.loans.model.arrived": "Llegó",
  "admin.loans.model.sent_back_to_the_lender": "Devuelto al prestador",
  "admin.loans.model.loan_in_borrowed": "Préstamo recibido (tomado en préstamo)",
  "admin.loans.model.loan_out_lent": "Préstamo concedido (prestado)",
  "admin.loans.model.who_lent_or_borrowed_the_valuation":
    "Quién prestó o recibió, la valoración, el seguro, las condiciones y las notas solo se muestran a quienes pueden editar todos los registros de este préstamo.",
  "admin.loans.due_loans.a_year": "Un año",
  "admin.loans.due_loans.you_can_t_change_it": "usted no puede cambiarlo",
  "admin.loans.due_loans.nothing_is_owed_on_it_any": "ya no hay nada pendiente en él",
  "admin.loans.due_loans.a_reminder_went_out_in_the":
    "se envió un recordatorio en los últimos 7 días",
  "admin.loans.due_loans.no_one_with_an_email_address":
    "nadie con correo electrónico puede modificarlo",
  "admin.loans.due_loans.the_email_couldn_t_be_queued":
    "no se pudo poner en cola el correo; intente de nuevo más tarde",
  "admin.loans.due_loans.remind_staff_about_number": "Recordar al personal sobre {number}",
  "admin.loans.due_loans.n_items": "{owed, plural, one {# objeto} other {# objetos}}",
  "admin.loans.due_loans.days": "{count, plural, one {# día} other {# días}}",
  "admin.movements.movements.you_may_not_see_this":
    "No puede ver esto: requiere Relaciones con donantes en el sitio.",
  "admin.movements.movements.number": "Número",
  "admin.movements.movements.day": "Día",
  "admin.movements.movements.reason": "Motivo",
  "admin.movements.movements.status": "Estado",
  "admin.movements.movements.overdue": " (atrasado)",
  "admin.movements.movements.loading": "Cargando…",
  "admin.movements.movements.site": "Sitio",
  "admin.movements.movements.accessioned_it_stays_so": "Ingresado: así se queda.",
  "admin.movements.movements.how": "Cómo",
  "admin.movements.movements.what_came_in": "Qué entró",
  "admin.movements.movements.what_leaves": "Qué sale",
  "admin.movements.movements.remove": "Quitar",
  "admin.movements.movements.add_an_object": "Agregar un objeto",
  "admin.movements.movements.save": "Guardar",
  "admin.movements.movements.print_receipt": "Imprimir recibo",
  "admin.movements.movements.accession_this": "Registrar como ingreso",
  "admin.movements.movements.makes_an_accession_from_this":
    "Crea un ingreso a partir de esta recepción, con su propietario y sus objetos, y marca la recepción como ingresada. Guarde primero cualquier cambio de arriba.",
  "admin.movements.movements.accession_number": "Número de ingreso",
  "admin.movements.movements.make_the_accession": "Crear el ingreso",
  "admin.movements.movements.see_its_loan": "Ver su préstamo",
  "admin.movements.movements.see_its_accession": "Ver su ingreso",
  "admin.movements.movements.print_the_receipt": "Imprimir el recibo",
  "admin.movements.movements.receipt_for_objects_received": "Recibo de objetos recibidos",
  "admin.movements.movements.receipt_for_objects_released": "Recibo de objetos entregados",
  "admin.movements.movements.objects": "Objetos",
  "admin.movements.movements.object": "Objeto",
  "admin.movements.movements.condition": "Estado de conservación",
  "admin.movements.movements.signed_for_the_owner_date":
    "Firma del propietario: ______________________   Fecha: ____________",
  "admin.movements.movements.signed_by_the_recipient_date":
    "Firma del destinatario: ______________________   Fecha: ____________",
  "admin.movements.movements.intake": "Recepción",
  "admin.movements.movements.things_that_arrive_before_they_are":
    "Cosas que llegan antes de ingresarse, o que quizá nunca se ingresen: un depósito, una consulta, una posible donación. Cada una recibe un número de entrada y un recibo para el propietario.",
  "admin.movements.movements.open": "Abierta",
  "admin.movements.movements.returned_to_the_owner": "Devuelta al propietario",
  "admin.movements.movements.kept": "Conservada",
  "admin.movements.movements.closed": "Cerrada",
  "admin.movements.movements.enquiry": "Consulta",
  "admin.movements.movements.for_identification": "Para identificación",
  "admin.movements.movements.offered_as_a_gift": "Ofrecido como donación",
  "admin.movements.movements.offered_for_sale": "Ofrecido en venta",
  "admin.movements.movements.deposit": "Depósito",
  "admin.movements.movements.loan_in": "Préstamo recibido",
  "admin.movements.movements.commission": "Encargo",
  "admin.movements.movements.found_in_the_collection": "Hallado en la colección",
  "admin.movements.movements.unsolicited": "No solicitado",
  "admin.movements.movements.other": "Otro",
  "admin.movements.movements.in_person": "En persona",
  "admin.movements.movements.by_post": "Por correo postal",
  "admin.movements.movements.by_courier": "Por mensajería",
  "admin.movements.movements.collected_by_staff": "Recogido por el personal",
  "admin.movements.movements.found": "Hallado",
  "admin.movements.movements.owner": "Propietario",
  "admin.movements.movements.depositor_if_not_the_owner": "Depositante, si no es el propietario",
  "admin.movements.movements.object_exit": "Salida de objetos",
  "admin.movements.movements.anything_that_leaves_for_any_reason":
    "Todo lo que sale por cualquier motivo: un depósito que se devuelve, un préstamo concedido, una transferencia, una disposición final, conservación fuera del sitio. Cada salida recibe un número y un recibo para el destinatario.",
  "admin.movements.movements.planned": "Planificada",
  "admin.movements.movements.done_it_has_left": "Hecha: ya salió",
  "admin.movements.movements.returned": "Devuelta",
  "admin.movements.movements.cancelled": "Cancelada",
  "admin.movements.movements.return_to_the_owner": "Devolución al propietario",
  "admin.movements.movements.transfer": "Transferencia",
  "admin.movements.movements.disposal": "Disposición final",
  "admin.movements.movements.sale": "Venta",
  "admin.movements.movements.repatriation_nagpra": "Repatriación (NAGPRA)",
  "admin.movements.movements.conservation_off_site": "Conservación fuera del sitio",
  "admin.movements.movements.photography": "Fotografía",
  "admin.movements.movements.research": "Investigación",
  "admin.movements.movements.collected": "Recogido",
  "admin.movements.movements.recipient": "Destinatario",
  "admin.movements.movements.authorised_by": "Autorizado por",
  "admin.movements.movements.new_title": "Nuevo: {title}",
  "admin.movements.movements.no_list_yet": "Aún no hay {list}.",
  "admin.movements.movements.a_day_such_as_2026_12": "Un día, como 2026-12-08.",
  "admin.movements.movements.entry_number": "Número de entrada",
  "admin.movements.movements.exit_number": "Número de salida",
  "admin.movements.movements.day_it_arrived": "Día en que llegó",
  "admin.movements.movements.day_planned": "Día previsto",
  "admin.movements.movements.day_it_left": "Día en que salió",
  "admin.movements.movements.not_recorded": "No registrado",
  "admin.movements.movements.day_it_was_authorised": "Día en que se autorizó",
  "admin.movements.movements.object_value": "Objeto {value}",
  "admin.movements.movements.condition_of_object_value":
    "Estado de conservación del objeto {value}",
  "admin.movements.movements.remove_object_value": "Quitar el objeto {value}",
  "admin.movements.movements.agreed_return_day": "Día de devolución acordado",
  "admin.movements.movements.expected_back_by": "Regreso previsto para",
  "admin.movements.movements.day_the_owner_accepted_the_receipt":
    "Día en que el propietario aceptó el recibo",
  "admin.movements.movements.day_it_came_back": "Día en que regresó",
  "admin.movements.movements.notes": "Notas",
  "admin.movements.movements.required_to_close_an_intake_or":
    "Obligatorio para cerrar una recepción o cancelar una salida.",
  "admin.movements.movements.enter_title": "Ingrese {title}",
  "admin.movements.movements.day_received": "Día de recepción",
  "admin.movements.movements.depositor": "Depositante",
  "admin.movements.movements.day_it_leaves": "Día en que sale",
  "admin.movements.movements.signed_for_organization_name_date":
    "Firmado por {organizationName}: ______________________   Fecha: ____________",
  "admin.pastperfect.alike":
    "Estas filas del archivo de contactos parecen ser la misma persona. Cada una entra como persona aparte; fusiónelas después en Autoridades.",
  "admin.pastperfect.alike_email": "Filas {rows}: el mismo correo electrónico",
  "admin.pastperfect.alike_name": "Filas {rows}: el mismo nombre",
  "admin.pastperfect.begun":
    "Estos archivos se empezaron a importar el {day} y entonces {count, plural, one {se creó # elemento} other {se crearon # elementos}}. Nada se crea dos veces: se continúa desde ahí.",
  "admin.pastperfect.bring_records": "Importar las personas y los registros",
  "admin.pastperfect.bring_registers": "Importar el resto",
  "admin.pastperfect.catalog":
    "{make, plural, one {# borrador nuevo} other {# borradores nuevos}}{here, plural, =0 {} one {, y # que ya está aquí por su número y se deja como está} other {, y # que ya están aquí por sus números y se dejan como están}}",
  "admin.pastperfect.check": "Revisar los archivos",
  "admin.pastperfect.check_again": "Revisar de nuevo",
  "admin.pastperfect.checking": "Leyendo los archivos…",
  "admin.pastperfect.column": "{column} ({table})",
  "admin.pastperfect.columns":
    "Columnas conservadas palabra por palabra en las notas del personal: {count, number}",
  "admin.pastperfect.columns_help":
    "Cada columna para la que Oculus no tiene lugar se conserva en las notas del personal con su nombre de PastPerfect. En cambio, puede enviar una columna de un catálogo a un campo.",
  "admin.pastperfect.currency": "Moneda de los importes",
  "admin.pastperfect.currency_help": "Tres letras, como USD. PastPerfect no lo indica.",
  "admin.pastperfect.file": "{name} ({rows, plural, one {# fila} other {# filas}})",
  "admin.pastperfect.files": "Archivos de PastPerfect",
  "admin.pastperfect.files_read": "Qué contiene cada archivo",
  "admin.pastperfect.filled":
    'PastPerfect no tiene nada para estos campos, que la plantilla exige, así que se llenan con el título o con "Not recorded in PastPerfect": {fields}.',
  "admin.pastperfect.go_on":
    "Lo creado hasta ahora se conserva. Presione el mismo botón para continuar.",
  "admin.pastperfect.intro":
    "Importa a este sitio una base de datos de PastPerfect 5: objetos, fotos, archivos y libros de biblioteca, contactos, ingresos, recibos, membresías, donaciones, ubicaciones, valores y estados de conservación. Todo entra como borradores solo para el personal; nada se publica. Primero revise los archivos: no se guarda nada hasta que presione un botón que lo indique.",
  "admin.pastperfect.kind.accessions": "Ingresos",
  "admin.pastperfect.kind.archives": "Archivos",
  "admin.pastperfect.kind.contacts": "Contactos",
  "admin.pastperfect.kind.custody": "Custodia temporal",
  "admin.pastperfect.kind.donations": "Donaciones",
  "admin.pastperfect.kind.dues": "Cuotas de membresía",
  "admin.pastperfect.kind.exhibit_items": "Objetos en exhibiciones",
  "admin.pastperfect.kind.exhibits": "Exhibiciones",
  "admin.pastperfect.kind.import": "La importación",
  "admin.pastperfect.kind.library": "Biblioteca",
  "admin.pastperfect.kind.loan_items": "Objetos en préstamo",
  "admin.pastperfect.kind.loans": "Préstamos concedidos",
  "admin.pastperfect.kind.locations": "Historial de ubicaciones",
  "admin.pastperfect.kind.names": "Personas nombradas en otras tablas",
  "admin.pastperfect.kind.objects": "Objetos",
  "admin.pastperfect.kind.photos": "Fotos",
  "admin.pastperfect.kind.pledges": "Compromisos de donación",
  "admin.pastperfect.leave_out": "Omitir este archivo",
  "admin.pastperfect.left":
    "Estas columnas contienen dinero sin dónde archivarlo, o datos para los que Oculus no tiene lugar, así que no se importan: {columns}. Conserve su copia de PastPerfect para ellos.",
  "admin.pastperfect.matched": "Personas que ya están aquí",
  "admin.pastperfect.matched_email":
    "Fila {row}, {name}: {title} aquí tiene el mismo correo electrónico",
  "admin.pastperfect.matched_help":
    "Cada una se vincula con la persona que ya está aquí, cuyos datos quedan como están. Marque una para crear una persona aparte.",
  "admin.pastperfect.matched_name": "Fila {row}, {name}: {title} aquí tiene el mismo nombre",
  "admin.pastperfect.memo_missing":
    "Esta tabla guarda sus textos largos en un archivo del mismo nombre terminado en .fpt. Elija ese también, o faltarán descripciones y notas.",
  "admin.pastperfect.more": "Y {count, number} más.",
  "admin.pastperfect.never":
    "Estas columnas pueden contener números de tarjeta, cuenta bancaria o seguro social, así que Oculus nunca las lee: {columns}.",
  "admin.pastperfect.not_permitted":
    "Solo los administradores del sistema pueden pasar una base de datos de PastPerfect a Oculus: contiene datos y valores de los donantes.",
  "admin.pastperfect.notes": "Notas del personal",
  "admin.pastperfect.past": "Importaciones desde PastPerfect",
  "admin.pastperfect.past_one":
    "{day}: {made, plural, one {# elemento creado} other {# elementos creados}}{undone, plural, =0 {} other {, # deshechos}}{left, plural, =0 {} other {, # conservados}}",
  "admin.pastperfect.place": "{table}, fila {row}",
  "admin.pastperfect.progress":
    "{done, number} de {total, number} hechos. Deje esta página abierta.",
  "admin.pastperfect.ran":
    "{made, number} creados{here, plural, =0 {} other {, # ya estaban aquí}}{refused, plural, =0 {.} other {, # sin importar.}}",
  "admin.pastperfect.reauth":
    "Para importar una base de datos completa se necesita su contraseña otra vez.",
  "admin.pastperfect.reauth_undo":
    "Para deshacer una importación se necesita su contraseña otra vez.",
  "admin.pastperfect.refused": "Estos no entrarán tal como están",
  "admin.pastperfect.refused_done": "Estos no se importaron",
  "admin.pastperfect.stale": "Algo cambió. Revise de nuevo antes de importar.",
  "admin.pastperfect.starting": "Iniciando…",
  "admin.pastperfect.step_records": "1. Personas y registros",
  "admin.pastperfect.step_records_help":
    "Crea las personas, sus datos de contacto y los registros de catálogo. Todo se puede deshacer, así que revise los registros antes del siguiente paso.",
  "admin.pastperfect.step_registers": "2. Ingresos, donaciones, ubicaciones, valores y lo demás",
  "admin.pastperfect.step_registers_help":
    "Archiva lo que Oculus conserva para siempre: ingresos, recibos, membresías, donaciones, compromisos de donación, dónde están las cosas, valores, revisiones de estado de conservación, exposiciones y préstamos. Deshacer después de esto cancela o vacía lo que puede, y un registro con una ubicación, un valor o una revisión de estado de conservación se queda.",
  "admin.pastperfect.template": "Plantilla para estos registros",
  "admin.pastperfect.thing.accession": "{count, plural, one {# ingreso} other {# ingresos}}",
  "admin.pastperfect.thing.agent":
    "{count, plural, one {# persona u organización} other {# personas y organizaciones}}",
  "admin.pastperfect.thing.campaign": "{count, plural, one {# campaña} other {# campañas}}",
  "admin.pastperfect.thing.condition":
    "{count, plural, one {# revisión de estado de conservación} other {# revisiones de estado de conservación}}",
  "admin.pastperfect.thing.contact":
    "{count, plural, one {datos de contacto de # persona} other {datos de contacto de # personas}}",
  "admin.pastperfect.thing.exhibition":
    "{count, plural, one {# exposición} other {# exposiciones}}",
  "admin.pastperfect.thing.fund":
    "{count, plural, one {# fondo monetario} other {# fondos monetarios}}",
  "admin.pastperfect.thing.gift": "{count, plural, one {# donación} other {# donaciones}}",
  "admin.pastperfect.thing.intake":
    "{count, plural, one {# recibo de custodia temporal} other {# recibos de custodia temporal}}",
  "admin.pastperfect.thing.level":
    "{count, plural, one {# nivel de membresía} other {# niveles de membresía}}",
  "admin.pastperfect.thing.loan": "{count, plural, one {# préstamo} other {# préstamos}}",
  "admin.pastperfect.thing.membership": "{count, plural, one {# membresía} other {# membresías}}",
  "admin.pastperfect.thing.move":
    "{count, plural, one {# ubicación de un objeto} other {# ubicaciones de objetos}}",
  "admin.pastperfect.thing.number_type":
    "{count, plural, one {# tipo de número de ID} other {# tipos de número de ID}}",
  "admin.pastperfect.thing.place":
    "{count, plural, one {# lugar de almacenamiento} other {# lugares de almacenamiento}}",
  "admin.pastperfect.thing.pledge":
    "{count, plural, one {# compromiso de donación} other {# compromisos de donación}}",
  "admin.pastperfect.thing.record": "{count, plural, one {# registro} other {# registros}}",
  "admin.pastperfect.thing.valuation": "{count, plural, one {# valoración} other {# valoraciones}}",
  "admin.pastperfect.title": "Pasar desde PastPerfect",
  "admin.pastperfect.undo": "Deshacer esta importación",
  "admin.pastperfect.undo_ask":
    "¿Deshacer todo lo que creó esta importación y que nadie ha cambiado desde entonces?",
  "admin.pastperfect.undo_left": "Estos se quedan",
  "admin.pastperfect.undo_yes": "Sí, deshacer",
  "admin.pastperfect.undoing": "Deshaciendo…",
  "admin.pastperfect.undone":
    "{count, plural, one {# elemento deshecho.} other {# elementos deshechos.}}",
  "admin.pastperfect.which_files":
    "En PastPerfect, use Utilities y luego Export, un archivo por cada catálogo. O elija las tablas de su carpeta de datos (archivos .dbf, con el archivo .fpt junto a cada uno). Puede elegirlos todos a la vez.",
  "admin.pastperfect.would_make": "Qué se crearía",
  "people.provider_accounts.title": "Cuentas de la organización",
  "people.provider_accounts.lead":
    "Las cuentas con las que inicia sesión en Oculus, además de su contraseña. Cada una quedó vinculada a esta persona la primera vez que la usó, y ninguna otra cuenta de ese proveedor puede iniciar sesión como ella.",
  "people.provider_accounts.tied": "Vinculada el {when}",
  "people.provider_accounts.off": "Desactivada en Reglas de inicio de sesión",
  "people.provider_accounts.untie": "Desvincular",
  "people.provider_accounts.untie_title": "¿Desvincular su cuenta de {label}?",
  "people.provider_accounts.untie_label": "Desvincular la cuenta",
  "people.provider_accounts.untie_body":
    "Se cierra su sesión dondequiera que la haya iniciado con ella. La próxima cuenta de {label} que inicie sesión con su dirección de correo y su código de Oculus quedará vinculada a esta persona, así que primero asegúrese de que esa dirección allí pertenezca a la persona correcta. Su contraseña sigue funcionando.",
  "people.provider_accounts.untied":
    "Desvinculada. Puede volver a iniciar sesión con {label} para vincular la cuenta que usa ahora.",
  "admin.records.authority_lookup.look_up_in": "Buscar en",
  "admin.records.authority_lookup.words_to_look_up": "Palabras para buscar",
  "admin.records.authority_lookup.looking_up": "Buscando…",
  "admin.records.authority_lookup.look_up": "Buscar",
  "admin.records.authority_lookup.close": "Cerrar",
  "admin.records.authority_lookup.only_the_words_above_are":
    "Solo se envían las palabras de arriba, nada más del registro.",
  "admin.records.authority_lookup.nothing_found": "No se encontró nada.",
  "admin.records.authority_lookup.look_up_results": "Resultados de la búsqueda",
  "admin.records.authority_lookup.type_up_to_200_characters_of":
    "Escriba hasta 200 caracteres de texto sin formato.",
  "admin.records.authority_lookup.too_many_look_ups_in_a":
    "Demasiadas búsquedas en un minuto. Espere un momento e intente de nuevo.",
  "admin.records.authority_lookup.the_look_up_didn_t_answer":
    "La búsqueda no respondió. Intente de nuevo más tarde o pegue el URI.",
  "admin.records.authority_lookup.look_up_field_label": "Buscar {fieldLabel}",
  "admin.records.authority_lookup.use_label": "Usar {label}",
  "admin.records.batch_upload.back_to_item_records": "Volver a los registros de objetos",
  "admin.records.batch_upload.add_many_files": "Agregar muchos archivos",
  "admin.records.batch_upload.choose_photos_scans_or_recordings":
    "Elija fotos, digitalizaciones o grabaciones, o una carpeta completa. Oculus lee el nombre de cada archivo para hallar un número de ID: un archivo que lleva el número de un registro de este sitio pasa a ese registro, y cualquier otro archivo se vuelve un borrador nuevo. Primero verá el plan y puede cambiar lo que quiera; no se guarda nada hasta que empiece, y nada se publica.",
  "admin.records.batch_upload.loading": "Cargando…",
  "admin.records.batch_upload.your_role_on_this_site":
    "Su rol en este sitio no incluye crear registros.",
  "admin.records.batch_upload.there_is_no_template_for":
    "Todavía no hay plantilla para objetos, así que no se pueden crear borradores nuevos. Un administrador del sistema agrega las plantillas.",
  "admin.records.batch_upload.no_template_allows_scans_and":
    "Ninguna plantilla admite digitalizaciones ni grabaciones, así que todavía no se pueden agregar archivos. Un administrador del sistema puede permitirlos en una plantilla en Configuración.",
  "admin.records.batch_upload.the_files": "Los archivos",
  "admin.records.batch_upload.ds5c740014_back_tif": "DS5C740014_back.tif",
  "admin.records.batch_upload.ds5c740014_2_jpg": "DS5C740014 (2).jpg",
  "admin.records.batch_upload.choose_files": "Elegir archivos",
  "admin.records.batch_upload.choose_a_folder": "Elegir una carpeta",
  "admin.records.batch_upload.reading_the_files_names": "Leyendo los nombres de los archivos…",
  "admin.records.batch_upload.reading_the_files_own_details":
    "Leyendo los datos propios de los archivos…",
  "admin.records.batch_upload.the_plan": "El plan",
  "admin.records.batch_upload.what_happened": "Qué pasó",
  "admin.records.batch_upload.record_type_for_new_drafts":
    "Tipo de registro para los borradores nuevos",
  "admin.records.batch_upload.template_for_new_drafts": "Plantilla para los borradores nuevos",
  "admin.records.batch_upload.number_in_the_file_s": "Número en el nombre del archivo",
  "admin.records.batch_upload.when_no_record_here_has":
    "Cuando ningún registro de aquí lo tiene todavía.",
  "admin.records.batch_upload.the_files_own_details": "Los datos propios de los archivos",
  "admin.records.batch_upload.the_title_date_caption_keywords":
    "El título, la fecha, el pie de foto, las palabras clave y el creador escritos en una foto, para los campos vacíos de su borrador nuevo.",
  "admin.records.batch_upload.each_file_and_what_happens": "Cada archivo y qué pasa con él",
  "admin.records.batch_upload.file": "Archivo",
  "admin.records.batch_upload.what_happens": "Qué pasa",
  "admin.records.batch_upload.note": "Nota",
  "admin.records.batch_upload.open_the_record": "Abrir el registro",
  "admin.records.batch_upload.start_again": "Empezar de nuevo",
  "admin.records.batch_upload.done_new_drafts_and_their":
    "Listo. Los borradores nuevos y sus archivos esperan entre los registros de objetos de este sitio; publique cada uno cuando esté listo.",
  "admin.records.batch_upload.done_but_some_files_failed":
    "Listo, pero algunos archivos fallaron: cada uno dice por qué. Abra su registro para intentar de nuevo.",
  "admin.records.batch_upload.the_file_is_empty": "El archivo está vacío.",
  "admin.records.batch_upload.its_name_holds_value": "Su nombre contiene {value}.",
  "admin.records.batch_upload.value_is_a_kind_record_which":
    "{value} es un registro de tipo {kind}, que no admite los archivos de un objeto. Ábralo para agregar el archivo allí, o cree un borrador nuevo.",
  "admin.records.batch_upload.ambiguous_is_held_by_records_number":
    "{ambiguous} lo tienen {records, number} registros aquí. Agréguelo desde la página del registro correcto o cree un borrador nuevo.",
  "admin.records.batch_upload.its_number_wasn_t_looked_up":
    "No se buscó su número: este lote tiene demasiados números distintos. Agregue menos archivos a la vez para comprobarlo.",
  "admin.records.batch_upload.no_record_here_has_first_yet":
    "Ningún registro de aquí tiene todavía {first}.",
  "admin.records.batch_upload.no_id_number_in_its_name": "No hay número de ID en su nombre.",
  "admin.records.batch_upload.that_is_files_number_files_add":
    "Son {files, number} archivos. Agregue como máximo {MAX_BATCH_FILES, number} a la vez.",
  "admin.records.batch_upload.the_files_names_couldn_t_be":
    "No se pudieron comprobar los nombres de los archivos: {problem}",
  "admin.records.batch_upload.you_may_not_make_records_here": "No puede crear registros aquí.",
  "admin.records.batch_upload.its_draft_couldn_t_be_made":
    "No se pudo crear su borrador: {problem}",
  "admin.records.batch_upload.no_template_allows_scans_and_recordings":
    "Ninguna plantilla admite digitalizaciones ni grabaciones, así que no se puede conservar el archivo.",
  "admin.records.batch_upload.message_its_scan_record_was_made":
    "{message} Se creó su registro de digitalización: abra el registro para intentar de nuevo.",
  "admin.records.batch_upload.made_a_new_draft_numbered_value":
    "Se creó un borrador nuevo con el número {value}",
  "admin.records.batch_upload.made_a_new_draft": "Se creó un borrador nuevo",
  "admin.records.batch_upload.with_the_file_s_own_details": "con los datos propios del archivo",
  "admin.records.batch_upload.the_file_s_own_details_didn":
    "Los datos propios del archivo no encajaban en los campos de la plantilla, así que se omitieron.",
  "admin.records.batch_upload.what_what2_and_added_the_file":
    "{what}{what2} y se agregó el archivo.{what3}",
  "admin.records.batch_upload.the_record": "el registro",
  "admin.records.batch_upload.added_to_title": "Agregado a {title}.",
  "admin.records.batch_upload.files_added_by_a_batch_upload":
    "Archivos agregados en una carga por lotes",
  "admin.records.batch_upload.at_most_max_batch_files_number":
    "Como máximo {MAX_BATCH_FILES, number} archivos a la vez. Antes de empezar solo se leen sus nombres. Para agregar un archivo a un registro, nómbrelo con su número, por ejemplo {name} o {name2}.",
  "admin.records.batch_upload.attach_number_to_add_to_records":
    "{attach, number} para agregar a registros de aquí, {new, number} borradores nuevos, {skip, number} omitidos.",
  "admin.records.batch_upload.done_number_added_failed_number_failed":
    "{done, number} agregados, {failed, number} fallidos, de {rows, number} archivos.",
  "admin.records.batch_upload.no_type": "Sin tipo",
  "admin.records.batch_upload.give_the_new_draft_that_number": "Dar ese número al borrador nuevo",
  "admin.records.batch_upload.leave_the_new_draft_without_a": "Dejar el borrador nuevo sin número",
  "admin.records.batch_upload.fill_new_drafts_from_them": "Llenar los borradores nuevos con ellos",
  "admin.records.batch_upload.leave_them_out": "No usarlos",
  "admin.records.batch_upload.add_to_title": "Agregar a {title}",
  "admin.records.batch_upload.new_draft_title_of": "Borrador nuevo: {titleOf}",
  "admin.records.batch_upload.skip_it": "Omitirlo",
  "admin.records.batch_upload.what_happens_to_file": "Qué pasa con {file}",
  "admin.records.batch_upload.add_attach_number_files": "Agregar {attach, number} archivos",
  "admin.records.batch_upload.the_digitized_event_couldn_t_be":
    'No se pudo agregar el evento "Digitized" a {eventsMissed, plural, one {# registro} other {# registros}}; agréguelo en la página del registro si lo necesita.',
  "admin.records.batch_upload.planned": "Planificado",
  "admin.records.batch_upload.adding": "Agregando…",
  "admin.records.batch_upload.added": "Agregado",
  "admin.records.batch_upload.failed": "Falló",
  "admin.records.batch_upload.skipped": "Omitido",
  "admin.records.capture_queue_panel.waiting_on_this_phone": "En espera en este teléfono",
  "admin.records.capture_queue_panel.nothing_waits_to_be_sent": "No hay nada por enviar.",
  "admin.records.capture_queue_panel.the_server_can_t_be":
    " Ahora no se puede conectar con el servidor: se envían cuando vuelva la señal.",
  "admin.records.capture_queue_panel.these_are_kept_only_in":
    "Esto se guarda solo en este navegador hasta que el servidor lo tenga. Al cerrar sesión se elimina lo que no se haya enviado, así como lo que siga aquí después de 7 días.",
  "admin.records.capture_queue_panel.waiting_to_be_sent": "En espera de envío",
  "admin.records.capture_queue_panel.another_site": " (otro sitio)",
  "admin.records.capture_queue_panel.try_again": "Intente de nuevo",
  "admin.records.capture_queue_panel.send_now": "Enviar ahora",
  "admin.records.capture_queue_panel.new_draft_title": "Borrador nuevo: {title}",
  "admin.records.capture_queue_panel.photo_entry_for_target_title":
    "Foto {entry}, para {targetTitle}",
  "admin.records.capture_queue_panel.the_server_didn_t_take_it": "El servidor no lo aceptó.",
  "admin.records.capture_queue_panel.waits_for_its_draft_which_the":
    "Espera su borrador, que el servidor no aceptó.",
  "admin.records.capture_queue_panel.sending": "Enviando…",
  "admin.records.capture_queue_panel.n_things_wait_to_be_sent":
    "{waiting, plural, one {# elemento espera} other {# elementos esperan}} para enviarse.",
  "admin.records.capture_queue_panel.this_draft": "este borrador",
  "admin.records.capture_queue_panel.this_photo": "esta foto",
  "admin.records.capture_queue_panel.delete_what": "Eliminar {what}",
  "admin.records.controls.choose_one": "Elija uno",
  "admin.records.controls.marked_staff_only_read_before":
    "Marcado solo para el personal: léalo antes de publicar",
  "admin.records.controls.under_a_staff_only_unit": "Bajo una unidad solo para el personal",
  "admin.records.controls.cancel": "Cancelar",
  "admin.records.eac_cpf_panel.authority_record_eac_cpf": "Registro de autoridad (EAC-CPF)",
  "admin.records.eac_cpf_panel.download_this_record_as_eac":
    "Descargue este registro como EAC-CPF, para los sistemas de otros archivos. Incluye los campos solo para el personal, así que no publique este archivo tal como está.",
  "admin.records.eac_cpf_panel.download_eac_cpf_2_0": "Descargar EAC-CPF 2.0",
  "admin.records.eac_cpf_panel.download_eac_cpf_1_x": "Descargar EAC-CPF 1.x",
  "admin.records.ead_import.import_a_finding_aid": "Importar un instrumento de descripción",
  "admin.records.ead_import.read_an_ead_file_ead":
    "Lea un archivo EAD (EAD 2002 o EAD3) como unidades archivísticas. Revisarlo no guarda nada; al importarlo, cada unidad se crea como borrador, nunca publicada, y el archivo se conserva con la importación.",
  "admin.records.ead_import.the_file_and_how_to": "El archivo y cómo leerlo",
  "admin.records.ead_import.choose_an_ead_file": "Elegir un archivo EAD",
  "admin.records.ead_import.choose_another_file": "Elegir otro archivo",
  "admin.records.ead_import.no_file_chosen": "No se eligió ningún archivo.",
  "admin.records.ead_import.template_for_the_units": "Plantilla para las unidades",
  "admin.records.ead_import.every_unit_follows_this_template":
    "Todas las unidades siguen esta plantilla. Los valores para los que no tiene campo van a sus notas o se indican abajo.",
  "admin.records.ead_import.identifier_type_for_the_file":
    "Tipo de identificador para los ID de unidad del archivo (opcional)",
  "admin.records.ead_import.for_example_a_legacy_code":
    "Por ejemplo, un tipo de código antiguo. Los registros nuevos igualmente reciben sus propios números.",
  "admin.records.ead_import.the_file_is_a_marc":
    "El archivo es un registro MARC (MARCXML o .mrc), de una colección o un objeto",
  "admin.records.ead_import.fill_missing_required_text_and":
    "Llenar los textos y fechas obligatorios que falten con “Not given in the imported finding aid.”",
  "admin.records.ead_import.checking": "Revisando…",
  "admin.records.ead_import.check_the_file": "Revisar el archivo",
  "admin.records.ead_import.working_a_large_file_can":
    "Trabajando. Un archivo grande puede tardar un minuto.",
  "admin.records.ead_import.checked_the_report_is_below": "Revisado. El informe está abajo.",
  "admin.records.ead_import.open_the_top_unit": "Abrir la unidad superior",
  "admin.records.ead_import.what_the_import_would_make": "Qué crearía la importación",
  "admin.records.ead_import.ead3": "EAD3",
  "admin.records.ead_import.ead_2002": "EAD 2002",
  "admin.records.ead_import.units_missing_required_values":
    "Unidades a las que les faltan valores obligatorios",
  "admin.records.ead_import.this_file_was_imported_before":
    "Este archivo ya se importó antes. Si lo importa de nuevo, se crea una segunda copia de cada unidad.",
  "admin.records.ead_import.import_it_again_as_a": "Importarlo de nuevo como copia nueva",
  "admin.records.ead_import.levels_changed": "Niveles cambiados",
  "admin.records.ead_import.names_in_the_file_for":
    "Nombres en el archivo (para registros de agentes)",
  "admin.records.ead_import.warnings": "Advertencias",
  "admin.records.ead_import.not_imported_from_the_file":
    "No importado del archivo (se conserva con la importación)",
  "admin.records.ead_import.importing": "Importando…",
  "admin.records.ead_import.nothing_is_published_or_changed":
    "Una importación no publica ni cambia nada; los registros existentes nunca se sobrescriben.",
  "admin.records.ead_import.show_all_items_number_title": "Mostrar los {items, number}: {title}",
  "admin.records.ead_import.and_n_more_the_server_counted":
    "Y {uncounted, plural, one {# más} other {# más}} que el servidor contó pero no enumeró.",
  "admin.records.ead_import.this_file_was_imported_before_choose":
    "Este archivo ya se importó antes. Elija «Importarlo de nuevo como copia nueva» para crear otra vez sus unidades.",
  "admin.records.ead_import.the_virus_scanner_found_a_virus":
    "El análisis antivirus encontró un virus en este archivo, así que no se importó nada y el archivo no se conservó.",
  "admin.records.ead_import.this_file_is_larger_than_the":
    "Este archivo es más grande de lo que admite el analizador antivirus, así que no se puede importar.",
  "admin.records.ead_import.the_file_couldn_t_be_scanned":
    "No se pudo analizar el archivo en busca de virus en este momento, así que no se importó nada. Intente de nuevo en un minuto.",
  "admin.records.ead_import.the_file_is_too_large_to":
    "El archivo es demasiado grande para importarlo (50 MB como máximo).",
  "admin.records.ead_import.you_can_t_add_archival_units":
    "No puede agregar unidades archivísticas en este sitio.",
  "admin.records.ead_import.too_many_files_checked_in_the":
    "Se revisaron demasiados archivos en el último minuto. Espere un minuto e intente de nuevo.",
  "admin.records.ead_import.another_finding_aid_is_still_being":
    "Todavía se está revisando o importando otro instrumento de descripción. Espere a que termine e intente de nuevo.",
  "admin.records.ead_import.chosen_file": "Elegido: {file}",
  "admin.records.ead_import.don_t_import_unit_ids": "No importar los ID de unidad",
  "admin.records.ead_import.the_file_marks_n_of_them":
    "El archivo marca {staffOnly, plural, one {# de ellos} other {# de ellos}} solo para el personal: lea cada uno antes de publicarlo.",
  "admin.records.ead_import.imported_n_units_as_drafts_what":
    "Se {created, plural, one {importó # unidad} other {importaron # unidades}} como borradores. {what}{link}",
  "admin.records.ead_import.n_archival_units_from_an_what":
    "{unitCount, plural, one {# unidad archivística} other {# unidades archivísticas}} de un archivo {what}{what2}: {LEVELS}.",
  "admin.records.ead_import.n_units_are_missing_values_the":
    "{blocked, plural, one {A # unidad le faltan} other {A # unidades les faltan}} valores que exige la plantilla, así que todavía no se puede importar nada. Llene los textos y fechas obligatorios, o elija una plantilla que no los exija.",
  "admin.records.ead_import.the_file_marks_n_units_as":
    "El archivo marca {staffOnlyUnits, plural, one {# unidad} other {# unidades}} como solo para el personal. Sus notas pasan únicamente a campos solo para el personal, pero sus títulos, identificadores, nombres y enlaces se importan como los de cualquier otra unidad: lea cada una antes de publicarla.",
  "admin.records.ead_import.n_units": "{units, plural, one {# unidad} other {# unidades}}",
  "admin.records.ead_import.import_n_units_as_drafts":
    "Importar {unitCount, plural, one {# unidad} other {# unidades}} como borradores",
  "admin.records.ead_import.job.needed":
    "Este archivo tiene más unidades de las que se importan en un solo paso, así que se importa en segundo plano: puede salir de esta página y volver. Hasta que termine ({minutes, plural, one {cerca de un minuto} other {cerca de # minutos}}), nadie más en su organización puede agregar ni mover unidades archivísticas, así que elija un momento tranquilo. Mantenga la sesión iniciada hasta que termine.",
  "admin.records.ead_import.job.start": "Importar {count, number} unidades en segundo plano",
  "admin.records.ead_import.job.title": "Importar en segundo plano",
  "admin.records.ead_import.job.file": "Archivo: {file}",
  "admin.records.ead_import.job.queued": "Iniciando.",
  "admin.records.ead_import.job.scanning": "Analizando el archivo en busca de virus.",
  "admin.records.ead_import.job.planning": "Leyendo el archivo.",
  "admin.records.ead_import.job.making":
    "Creando las unidades. Nadie más en su organización puede agregar ni mover unidades archivísticas hasta que esto termine.",
  "admin.records.ead_import.job.keeping": "Guardando el archivo con la importación.",
  "admin.records.ead_import.job.stopping": "Deteniendo. No se conserva nada de lo que creó.",
  "admin.records.ead_import.job.progress": "{made, number} de {total, number} unidades creadas",
  "admin.records.ead_import.job.stop": "Detener la importación",
  "admin.records.ead_import.job.stop_help":
    "Una importación crea todas las unidades o ninguna: al detenerla se quita lo que haya creado hasta ahora.",
  "admin.records.ead_import.job.done":
    "{count, plural, one {Se importó # unidad como borrador.} other {Se importaron # unidades como borradores.}}",
  "admin.records.ead_import.job.staff_only":
    "{count, plural, one {El archivo marca # de ellas solo para el personal: léala antes de publicarla.} other {El archivo marca # de ellas solo para el personal: lea cada una antes de publicarla.}}",
  "admin.records.ead_import.job.cancelled": "La importación se detuvo y no se creó nada.",
  "admin.records.ead_import.job.failed": "No se importó nada. {why}",
  "admin.records.ead_import.job.failed_unknown": "Intente de nuevo.",
  "admin.records.ead_import.job.signed_out":
    "Se cerró su sesión mientras se ejecutaba. Inicie sesión, manténgala iniciada e importe el archivo de nuevo.",
  "admin.records.ead_import.job.lost":
    "Esta importación ya no se está ejecutando: el servidor se reinició. Si no había terminado, no se creó nada. Busque el instrumento de descripción en sus registros e importe el archivo de nuevo si no está.",
  "admin.records.ead_import.job.running":
    "Ya hay una importación en curso para su organización. Espere a que termine e intente de nuevo.",
  "admin.records.ead_import.job.busy":
    "El servidor está ejecutando todas las importaciones que puede. Intente de nuevo en unos minutos.",
  "admin.records.ead_panel.finding_aid_ead": "Instrumento de descripción (EAD)",
  "admin.records.ead_panel.download_this_unit_and_everything":
    "Descargue esta unidad y todo lo que está debajo como instrumento de descripción EAD. Incluye los campos solo para el personal, marcados como tales, así que no publique este archivo tal como está.",
  "admin.records.ead_panel.download_ead_2002_for_taro": "Descargar EAD 2002 (para TARO)",
  "admin.records.ead_panel.download_ead3": "Descargar EAD3",
  "admin.records.ead_panel.download_a_printable_pdf": "Descargar un PDF para imprimir",
  "admin.records.ead_panel.download_marcxml": "Descargar MARCXML",
  "admin.records.ead_panel.download_marc_mrc": "Descargar MARC (.mrc)",
  "admin.records.ead_panel.or_download_this_unit_alone_as":
    "O descargue solo esta unidad como registro MARC para catálogos de bibliotecas como WorldCat. Los campos solo para el personal se incluyen como notas locales (590) marcadas “Staff only”.",
  "admin.records.existing_scans.choose_files_already_in_oculus":
    "Elegir archivos que ya están en Oculus",
  "admin.records.existing_scans.search_this_site_s_scans":
    "Buscar en las digitalizaciones y grabaciones de este sitio",
  "admin.records.existing_scans.words_from_a_title_or":
    "Palabras de un título, o déjelo vacío para ver los más recientes.",
  "admin.records.existing_scans.search": "Buscar",
  "admin.records.existing_scans.result_of_linking": "Resultado de la vinculación",
  "admin.records.existing_scans.no_scans_or_recordings_found":
    "No se encontraron digitalizaciones ni grabaciones.",
  "admin.records.existing_scans.scans_and_recordings_you_may":
    "Digitalizaciones y grabaciones que puede elegir",
  "admin.records.existing_scans.move_and_link": "Mover y vincular",
  "admin.records.existing_scans.cancel": "Cancelar",
  "admin.records.existing_scans.image": "Imagen",
  "admin.records.existing_scans.published": "Publicado",
  "admin.records.existing_scans.draft": "Borrador",
  "admin.records.existing_scans.linked": "Vinculado.",
  "admin.records.existing_scans.you_may_not_change_this_scan":
    "No puede cambiar esta digitalización.",
  "admin.records.existing_scans.n_of_these_already_show_other":
    "{count, plural, one {«{titleOf}» ya muestra otro objeto.} other {# de estos ya muestran otros objetos.}} Al vincularlos se mueven a este objeto.",
  "admin.records.existing_scans.link_n_files_to_this_item":
    "Vincular {picked, plural, one {# archivo} other {# archivos}} a este objeto",
  "admin.records.field_input.staff_only": "Solo para el personal",
  "admin.records.field_input.rights_statement_or_license": "Declaración de derechos o licencia",
  "admin.records.field_input.open_the_linked_record": "Abrir el registro vinculado",
  "admin.records.field_input.a_unit_above": "una unidad superior",
  "admin.records.field_input.relationship": "Relación",
  "admin.records.field_input.how_this_record_relates_to":
    "Cómo se relaciona este registro con el que enlaza.",
  "admin.records.field_input.an_edtf_date_1909_1909_04":
    "Una fecha EDTF: 1909, 1909-04-25, 1909~ para alrededor de 1909, 195X para la década de 1950.",
  "admin.records.field_input.a_number_such_as_12_or": "Un número, como 12 o 3.5.",
  "admin.records.field_input.one_to_three_sizes_in_one":
    "De una a tres medidas en una misma unidad, como 8 y 10 pulgadas.",
  "admin.records.field_input.an_amount_with_at_most_two":
    "Un importe con dos decimales como máximo, y su moneda.",
  "admin.records.field_input.hours_minutes_and_seconds_leave_out":
    "Horas, minutos y segundos; omita los que no necesite.",
  "admin.records.field_input.in_decimal_degrees_such_as_29":
    "En grados decimales, como 29.46 y -95.05.",
  "admin.records.field_input.an_email_address": "Una dirección de correo electrónico.",
  "admin.records.field_input.a_phone_number_with_its_country":
    "Un número de teléfono, con el código de país si no es local.",
  "admin.records.field_input.from_min_to_max": "De {min} a {max}.",
  "admin.records.field_input.at_least_min": "Como mínimo {min}.",
  "admin.records.field_input.at_most_max": "Como máximo {max}.",
  "admin.records.field_input.required": "(obligatorio)",
  "admin.records.field_input.never_shown_on_public_sites": "Nunca se muestra en sitios públicos.",
  "admin.records.field_input.not_said": "Sin indicar",
  "admin.records.field_input.yes": "Sí",
  "admin.records.field_input.no": "No",
  "admin.records.field_input.none": "Ninguno",
  "admin.records.field_input.sub_required": "{sub} (obligatorio)",
  "admin.records.field_input.a_date_such_as_1921_or": "Una fecha como 1921 o 1921-05-03.",
  "admin.records.field_input.choose_a_unit": "Elija una unidad",
  "admin.records.field_input.local_term": "Término local",
  "admin.records.field_input.inherited_from": "Heredado de",
  "admin.records.field_input.the_unit_above": "la unidad superior",
  "admin.records.field_input.inherited_a_value_here_replaces_it":
    "{inherited}. Un valor aquí lo reemplaza en este registro.",
  "admin.records.field_input.field_index_of_list_number": "{field} {index} de {list, number}",
  "admin.records.field_input.remove_field_index": "Quitar {field} {index}",
  "admin.records.field_input.add_another_field": "Agregar otro: {field}",
  "admin.records.file_hold_queue.someone_who_may_publish_this":
    "Alguien que pueda publicar este registro lo aprueba o lo rechaza.",
  "admin.records.file_hold_queue.it_is_taken_off_its":
    "Se quita de su registro y nunca se muestra en el sitio público. Para tenerlo allí otra vez, hay que subirlo de nuevo.",
  "admin.records.file_hold_queue.files_waiting_for_approval": "Archivos en espera de aprobación",
  "admin.records.file_hold_queue.files_added_to_published_records":
    "Archivos agregados a registros publicados, y retiros de sus archivos, retenidos hasta que alguien que pueda publicar el registro los apruebe. Un archivo en espera de agregarse aún no está en el sitio público; uno en espera de quitarse todavía está allí.",
  "admin.records.file_hold_queue.more_files_are_waiting_than":
    "Hay más archivos en espera de los que muestra esta lista. Decida sobre estos y aparecerán los demás aquí.",
  "admin.records.file_hold_queue.no_files_are_waiting_for":
    "No hay archivos en espera de aprobación.",
  "admin.records.file_hold_queue.you_don_t_have_permission_to":
    "No tiene permiso para aprobar ni rechazar archivos aquí.",
  "admin.records.file_hold_queue.someone_has_already_decided_this":
    "Alguien ya decidió sobre esto.",
  "admin.records.file_hold_queue.this_is_no_longer_waiting_it":
    "Esto ya no está en espera: se decidió, o su archivo o registro ya no existe.",
  "admin.records.file_hold_queue.add_name_file_media_type": "Agregar {name} ({file}, {mediaType})",
  "admin.records.file_hold_queue.approved_name_on_record_title_the":
    "Aprobado: {name} en {recordTitle}. El sitio público lo muestra una vez analizado.",
  "admin.records.file_hold_queue.rejected_name_was_taken_off_record":
    "Rechazado: {name} se quitó de {recordTitle}.",
  "admin.records.file_hold_queue.remove_name_file_media_type":
    "Quitar {name} ({file}, {mediaType})",
  "admin.records.file_hold_queue.approved_name_was_removed_from_record":
    "Aprobado: {name} se quitó de {recordTitle}.",
  "admin.records.file_hold_queue.rejected_name_stays_on_record_title":
    "Rechazado: {name} se queda en {recordTitle}.",
  "admin.records.file_hold_queue.what_asked_proposed_at_open_the":
    "{what}. Solicitado el {proposedAt}. Abra el registro para ver el archivo.",
  "admin.records.file_hold_queue.approve_file": "Aprobar {file}",
  "admin.records.file_hold_queue.approve_removing_file": "Aprobar que se quite {file}",
  "admin.records.file_hold_queue.reject_file": "Rechazar {file}",
  "admin.records.file_hold_queue.keep_file": "Conservar {file}",
  "admin.records.file_hold_queue.reject_file_2": "¿Rechazar {file}?",
  "admin.records.file_hold_queue.reject_the_file": "Rechazar el archivo",
  "admin.records.files_panel.none": "Ninguno",
  "admin.records.files_panel.waiting_for_approval": "En espera de aprobación",
  "admin.records.files_panel.removal_waiting_for_approval": "Retiro en espera de aprobación",
  "admin.records.files_panel.too_large_to_preview_on":
    "Demasiado grande para la vista previa en este servidor",
  "admin.records.files_panel.files_marked_not_yet_scanned":
    "Los archivos marcados como Aún sin analizar se agregaron antes de que se activara el análisis antivirus. Todavía se pueden abrir mientras esperan su primer análisis. Si se vuelve a subir el mismo archivo, todas sus copias esperan ese análisis antes de poder abrirse.",
  "admin.records.files_panel.files_marked_too_large_to":
    "Los archivos marcados como Demasiado grande para analizar superan lo que admite el analizador antivirus, así que no se han analizado en busca de virus. Se agregaron antes de que se activara el análisis o antes de que se redujera su límite, y todavía se pueden abrir: ábralos solo si confía en su procedencia.",
  "admin.records.files_panel.files": "Archivos",
  "admin.records.files_panel.photos_scans_and_other_files":
    "Fotos, digitalizaciones y otros archivos que se conservan con este registro. Oculus lee cada archivo para saber qué es en realidad, diga lo que diga su nombre.",
  "admin.records.files_panel.this_record_is_published_a":
    "Este registro está publicado. Un archivo que agregue aquí pasa a su sitio público: de inmediato, o después de aprobarse si su organización revisa los cambios a registros publicados.",
  "admin.records.files_panel.add_files": "Agregar archivos",
  "admin.records.files_panel.cancel_uploads": "Cancelar las subidas",
  "admin.records.files_panel.uploads": "Subidas",
  "admin.records.files_panel.waiting": "En espera",
  "admin.records.files_panel.it_is_taken_off_this":
    "Se quita de este registro. Su copia en el servidor se elimina cuando ningún registro la use.",
  "admin.records.files_panel.it_is_taken_off_this_2":
    "Se quita de este registro y nunca se muestra en el sitio público. Para tenerlo aquí otra vez, hay que subirlo de nuevo.",
  "admin.records.files_panel.uploading": "Subiendo…",
  "admin.records.files_panel.loading_the_player": "Cargando el reproductor…",
  "admin.records.files_panel.loading_the_files": "Cargando los archivos…",
  "admin.records.files_panel.no_files_yet": "Todavía no hay archivos.",
  "admin.records.files_panel.a_file_marked_waiting_for":
    "Un archivo marcado En espera de aprobación aún no está en el sitio público, y uno marcado Retiro en espera de aprobación todavía está allí, hasta que decida alguien que pueda publicar este registro.",
  "admin.records.files_panel.files_on_this_record": "Archivos de este registro",
  "admin.records.files_panel.preview": "Vista previa",
  "admin.records.files_panel.name": "Nombre",
  "admin.records.files_panel.size": "Tamaño",
  "admin.records.files_panel.type": "Tipo",
  "admin.records.files_panel.added": "Agregado",
  "admin.records.files_panel.virus_scan": "Análisis antivirus",
  "admin.records.files_panel.approval": "Aprobación",
  "admin.records.files_panel.actions": "Acciones",
  "admin.records.files_panel.view": "Ver",
  "admin.records.files_panel.play": "Reproducir",
  "admin.records.files_panel.approve_name": "Aprobar {name}",
  "admin.records.files_panel.approved_name_the_public_site_shows":
    "Se aprobó {name}. El sitio público lo muestra una vez analizado.",
  "admin.records.files_panel.reject_name": "Rechazar {name}",
  "admin.records.files_panel.rejected_name_it_was_taken_off":
    "Se rechazó {name}. Se quitó de este registro.",
  "admin.records.files_panel.take_back_name": "Retirar {name}",
  "admin.records.files_panel.took_back_name_it_is_off":
    "Se retiró {name}. Ya no está en este registro.",
  "admin.records.files_panel.approve_removing_name": "Aprobar que se quite {name}",
  "admin.records.files_panel.removed_name": "Se quitó {name}.",
  "admin.records.files_panel.keep_name": "Conservar {name}",
  "admin.records.files_panel.kept_name_it_stays_on_this":
    "Se conservó {name}. Se queda en este registro.",
  "admin.records.files_panel.cancel_removing_name": "Cancelar el retiro de {name}",
  "admin.records.files_panel.name_stays_on_this_record_its":
    "{name} se queda en este registro: se canceló su retiro.",
  "admin.records.files_panel.scanning": "Analizando…",
  "admin.records.files_panel.clean": "Limpio",
  "admin.records.files_panel.infected_quarantined": "Infectado (en cuarentena)",
  "admin.records.files_panel.scan_failed": "Falló el análisis",
  "admin.records.files_panel.not_scanned": "Sin analizar",
  "admin.records.files_panel.not_yet_scanned": "Aún sin analizar",
  "admin.records.files_panel.too_large_to_scan": "Demasiado grande para analizar",
  "admin.records.files_panel.waiting_for_a_scanner": "En espera de un analizador",
  "admin.records.files_panel.download_once_the_scan_is_done":
    "Se puede descargar cuando termine el análisis",
  "admin.records.files_panel.download_once_a_scan_succeeds":
    "Se puede descargar cuando un análisis tenga éxito",
  "admin.records.files_panel.quarantined_can_t_be_downloaded":
    "En cuarentena: no se puede descargar",
  "admin.records.files_panel.released_from_quarantine_download_once_a":
    "Liberado de cuarentena: se puede descargar cuando haya un analizador antivirus configurado y lo declare limpio",
  "admin.records.files_panel.n_bytes": "{bytes, plural, one {# byte} other {# bytes}}",
  "admin.records.files_panel.it_couldn_t_be_uploaded_try": "No se pudo subir. Intente de nuevo.",
  "admin.records.files_panel.it_is_larger_than_this_server":
    "Es más grande de lo que admite este servidor.",
  "admin.records.files_panel.it_is_larger_than_the_virus":
    "Es más grande de lo que admite el analizador antivirus.",
  "admin.records.files_panel.your_organization_has_used_all_its":
    "Su organización ha usado todo su espacio para archivos.",
  "admin.records.files_panel.the_server_is_running_out_of":
    "El servidor se está quedando sin espacio en disco. Consulte a quien administra Oculus.",
  "admin.records.files_panel.the_file_is_empty": "El archivo está vacío.",
  "admin.records.files_panel.its_name_can_t_be_kept":
    "No se puede conservar su nombre: cámbielo e intente de nuevo.",
  "admin.records.files_panel.someone_else_changed_this_record_reload":
    "Otra persona cambió este registro. Vuelva a cargarlo y suba el archivo otra vez.",
  "admin.records.files_panel.you_may_not_add_files_to":
    "No puede agregar archivos a este registro.",
  "admin.records.files_panel.this_server_isn_t_set_up":
    "Este servidor no está configurado para guardar archivos.",
  "admin.records.files_panel.not_sent": "No enviado.",
  "admin.records.files_panel.it_is_larger_than_this_server_2":
    "Es más grande de lo que admite este servidor ({max}).",
  "admin.records.files_panel.added_it_waits_for_approval_before":
    "Agregado. Espera aprobación antes de que el sitio público lo muestre.",
  "admin.records.files_panel.added_2": "Agregado.",
  "admin.records.files_panel.cancelled": "Cancelado.",
  "admin.records.files_panel.removing_file_waits_for_approval_it":
    "El retiro de {file} espera aprobación. Se queda en el sitio público hasta que alguien que pueda publicar este registro lo apruebe, aquí o en Pendientes de revisión.",
  "admin.records.files_panel.removed_file": "Se quitó {file}.",
  "admin.records.files_panel.you_may_remove_only_the_files":
    "Solo puede quitar los archivos que usted agregó.",
  "admin.records.files_panel.its_removal_is_already_waiting_for":
    "Su retiro ya está en espera de aprobación.",
  "admin.records.files_panel.file_wasn_t_removed_why": "No se quitó {file}. {why}",
  "admin.records.files_panel.someone_else_already_decided_it":
    "Otra persona ya decidió al respecto.",
  "admin.records.files_panel.you_may_not_decide_this": "No puede decidir sobre esto.",
  "admin.records.files_panel.it_is_no_longer_waiting": "Ya no está en espera.",
  "admin.records.files_panel.nothing_changed_for_file_why": "No cambió nada para {file}. {why}",
  "admin.records.files_panel.viruses_were_found_in_n_files":
    "{infected, plural, one {Se encontró un virus en un archivo. Está en cuarentena: nadie puede descargarlo ni abrirlo.} other {Se encontraron virus en # archivos. Están en cuarentena: nadie puede descargarlos ni abrirlos.}}",
  "admin.records.files_panel.files_up_to_max_file_bytes":
    "Archivos de hasta {maxFileBytes} cada uno",
  "admin.records.files_panel.upload_of_name": "Subida de {name}",
  "admin.records.files_panel.sent_of_size_text": "{sent} de {sizeText}",
  "admin.records.files_panel.cancel_name": "Cancelar {name}",
  "admin.records.files_panel.this_file": "este archivo",
  "admin.records.files_panel.remove_removing": "¿Quitar {removing}?",
  "admin.records.files_panel.remove_the_file": "Quitar el archivo",
  "admin.records.files_panel.reject_file": "¿Rechazar {file}?",
  "admin.records.files_panel.take_back_file": "¿Retirar {file}?",
  "admin.records.files_panel.reject_the_file": "Rechazar el archivo",
  "admin.records.files_panel.take_the_file_back": "Retirar el archivo",
  "admin.records.files_panel.done_added": "{done} agregados.",
  "admin.records.files_panel.the_files_couldn_t_be_loaded":
    "No se pudieron cargar los archivos. {problem}",
  "admin.records.files_panel.preview_name": "Vista previa de {name}",
  "admin.records.files_panel.play_name": "Reproducir {name}",
  "admin.records.files_panel.download_name": "Descargar {name}",
  "admin.records.files_panel.remove_name": "Quitar {name}",
  "admin.records.file_viewer.previous_image": "Imagen anterior",
  "admin.records.file_viewer.next_image": "Imagen siguiente",
  "admin.records.file_viewer.close_preview": "Cerrar la vista previa",
  "admin.records.file_viewer.this_image_can_t_be_shown":
    "Esta imagen no se puede mostrar aquí: es demasiado grande o no es una imagen simple. Descárguela para verla.",
  "admin.records.file_viewer.this_file_is_no_longer_on":
    "Este archivo ya no está en el registro. Vuelva a cargar la página.",
  "admin.records.file_viewer.this_image_hasn_t_passed_its":
    "Esta imagen aún no ha pasado su análisis antivirus, así que no se puede mostrar. Intente de nuevo en un momento.",
  "admin.records.file_viewer.a_virus_was_found_in_this":
    "Se encontró un virus en este archivo. Está en cuarentena y no se puede mostrar.",
  "admin.records.file_viewer.you_have_been_signed_out_sign":
    "Se cerró su sesión. Inicie sesión de nuevo para ver esta imagen.",
  "admin.records.file_viewer.too_many_files_are_open_at":
    "Hay demasiados archivos abiertos a la vez. Cierre algunos e intente de nuevo.",
  "admin.records.file_viewer.the_image_couldn_t_be_loaded":
    "No se pudo cargar la imagen. Intente de nuevo en un momento o descárguela.",
  "admin.records.file_viewer.preview_of_current": "Vista previa de {current}",
  "admin.records.file_viewer.image_at_of_count_number": "Imagen {at} de {count, number}",
  "admin.records.file_viewer.download_current": "Descargar {current}",
  "admin.records.history_panel.history": "Historial",
  "admin.records.history_panel.every_save_and_status_change":
    "Se conserva cada guardado y cambio de estado. Al restaurar una versión anterior se guarda como una nueva, así que no se pierde nada.",
  "admin.records.history_panel.public_values_would_change": "Cambiarían valores públicos",
  "admin.records.history_panel.restoring_would_change_these_fields":
    "Al restaurar cambiarían estos campos, que ahora son públicos. Sus valores anteriores pueden haber sido solo para el personal cuando se guardaron. Confirme que se pueden mostrar en sitios públicos:",
  "admin.records.history_panel.loading_the_history": "Cargando el historial…",
  "admin.records.history_panel.versions_newest_first":
    "Versiones, de la más reciente a la más antigua",
  "admin.records.history_panel.current": " (actual)",
  "admin.records.history_panel.save_or_discard_your_changes":
    "Guarde o descarte sus cambios antes de restaurar una versión.",
  "admin.records.history_panel.title": "Título",
  "admin.records.history_panel.compare_two_versions": "Comparar dos versiones",
  "admin.records.history_panel.from_version": "Desde la versión",
  "admin.records.history_panel.choose_a_version": "Elija una versión",
  "admin.records.history_panel.to_version": "Hasta la versión",
  "admin.records.history_panel.compare": "Comparar",
  "admin.records.history_panel.field": "Campo",
  "admin.records.history_panel.before": "Antes",
  "admin.records.history_panel.after": "Después",
  "admin.records.history_panel.none": "(ninguno)",
  "admin.records.history_panel.you": "Usted",
  "admin.records.history_panel.someone_else": "Otra persona",
  "admin.records.history_panel.version_version_can_t_be_restored":
    "No se puede restaurar la versión {version}: {issues}",
  "admin.records.history_panel.version_version": "Versión {version}",
  "admin.records.history_panel.restore_version_version": "¿Restaurar la versión {version}?",
  "admin.records.history_panel.restore_and_confirm_these_values":
    "Restaurar y confirmar estos valores",
  "admin.records.history_panel.restore_this_version": "Restaurar esta versión",
  "admin.records.history_panel.the_record_goes_back_to_how":
    "El registro vuelve a como estaba en la versión {version} y se guarda como una versión nueva. Sus números de ID y su estado no cambian.",
  "admin.records.history_panel.the_history_couldn_t_be_loaded":
    "No se pudo cargar el historial. {problem}",
  "admin.records.history_panel.version_version_what_action": "Versión {version}{what}: {action}",
  "admin.records.history_panel.changed_changed_fields": "Cambios: {changedFields}",
  "admin.records.history_panel.reason_reason": "Motivo: {reason}",
  "admin.records.history_panel.view_version_version": "Ver la versión {version}",
  "admin.records.history_panel.restore_version_version_2": "Restaurar la versión {version}",
  "admin.records.history_panel.close_version_version": "Cerrar la versión {version}",
  "admin.records.history_panel.versions_from_and_to_are_the":
    "Las versiones {from} y {to} son iguales.",
  "admin.records.history_panel.from_version_from_to_version_to":
    "De la versión {from} a la versión {to}",
  "admin.records.item_files.files": "Archivos",
  "admin.records.item_files.photos_scans_and_recordings_of":
    "Fotos, escaneos y grabaciones de este objeto. Cada archivo se conserva como su propio registro de digitalización, vinculado a este objeto, donde puede verlo, descargarlo o quitarlo.",
  "admin.records.item_files.new_files_start_as_drafts":
    "Los archivos nuevos empiezan como borradores: publique cada uno desde su propia página para mostrarlo en el sitio público.",
  "admin.records.item_files.no_template_allows_scans_and":
    "Ninguna plantilla permite digitalizaciones ni grabaciones, así que todavía no se pueden agregar archivos. Un administrador del sistema puede permitirlas en una plantilla en Configuración.",
  "admin.records.item_files.add_files": "Agregar archivos",
  "admin.records.item_files.choose_files_already_in_oculus":
    "Elegir archivos que ya están en Oculus",
  "admin.records.item_files.take_photos": "Tomar fotos",
  "admin.records.item_files.files_being_added": "Archivos que se están agregando",
  "admin.records.item_files.waiting": "En espera",
  "admin.records.item_files.this_item_s_files_couldn":
    "No se pudo obtener la lista de archivos de este objeto. Vuelva a cargar para intentar de nuevo.",
  "admin.records.item_files.no_files_yet": "Todavía no hay archivos.",
  "admin.records.item_files.this_item_s_files": "Archivos de este objeto",
  "admin.records.item_files.image": "Imagen",
  "admin.records.item_files.published": "Publicado",
  "admin.records.item_files.draft": "Borrador",
  "admin.records.item_files.the_file_is_empty": "El archivo está vacío.",
  "admin.records.item_files.untitled_file": "Archivo sin título",
  "admin.records.item_files.you_may_not_add_records_here": "No puede agregar registros aquí.",
  "admin.records.item_files.its_record_couldn_t_be_made": "No se pudo crear su registro: {problem}",
  "admin.records.item_files.added": "Agregado.",
  "admin.records.item_files.error_its_record_was_made_open":
    "{error} Se creó su registro: ábralo abajo para intentar de nuevo.",
  "admin.records.item_files.adding_name": "Agregando {name}",
  "admin.records.item_files.sent_of_size_text": "{sent} de {sizeText}",
  "admin.records.item_files.n_files": "{count, plural, one {# archivo} other {# archivos}}",
  "admin.records.item_list.item_records_every_photo_letter":
    "Registros de objetos: cada foto, carta, mapa, grabación y objeto de este sitio. Búsquelos o filtre la lista por estado y tipo.",
  "admin.records.item_list.add_many_files": "Agregar muchos archivos",
  "admin.records.item_list.item_records": "Registros de objetos",
  "admin.records.item_list.search_this_site_s_records": "Buscar en los registros de este sitio",
  "admin.records.item_list.words_from_titles_and_fields":
    "Palabras de títulos y campos, o un número de ID.",
  "admin.records.item_list.search": "Buscar",
  "admin.records.item_list.clear_search": "Borrar la búsqueda",
  "admin.records.item_list.status": "Estado",
  "admin.records.item_list.record_type": "Tipo de registro",
  "admin.records.item_list.order": "Orden",
  "admin.records.item_list.search_results_come_best_match":
    "Los resultados de la búsqueda aparecen con las mejores coincidencias primero.",
  "admin.records.item_list.loading_records": "Cargando registros…",
  "admin.records.item_list.load_the_records_again": "Volver a cargar los registros",
  "admin.records.item_list.no_records_match_try_other":
    "Ningún registro coincide. Pruebe con otras palabras o borre los filtros.",
  "admin.records.item_list.this_site_has_no_records": "Este sitio todavía no tiene registros.",
  "admin.records.item_list.catalog_the_first_item": "Catalogar el primer objeto",
  "admin.records.item_list.search_results": "Resultados de la búsqueda",
  "admin.records.item_list.records": "Registros",
  "admin.records.item_list.title": "Título",
  "admin.records.item_list.kind_and_type": "Clase y tipo",
  "admin.records.item_list.last_changed": "Último cambio",
  "admin.records.item_list.keep_as_a_set": "Guardar como conjunto",
  "admin.records.item_list.keep_the_records_on_this":
    "Guardar los registros de esta página como un conjunto llamado",
  "admin.records.item_list.pages": "Páginas",
  "admin.records.item_list.previous_page": "Página anterior",
  "admin.records.item_list.next_page": "Página siguiente",
  "admin.records.item_list.catalog_an_item": "Catalogar un objeto",
  "admin.records.item_list.any_status": "Cualquier estado",
  "admin.records.item_list.any_type": "Cualquier tipo",
  "admin.records.item_list.best_match": "Mejor coincidencia",
  "admin.records.item_list.last_changed_first": "Modificados recientemente primero",
  "admin.records.item_list.title_a_to_z": "Título, de la A a la Z",
  "admin.records.item_list.the_records_couldn_t_be_loaded":
    "No se pudieron cargar los registros. {problem}",
  "admin.records.item_list.what_page_pages_number": "{what}, página {pages, number}",
  "admin.records.name_composer.build_the_name_from_its": "Formar el nombre a partir de sus partes",
  "admin.records.name_composer.the_authorized_form_of_the": "La forma autorizada del nombre",
  "admin.records.name_composer.in_the_order_the_library":
    "En el orden que usan los encabezamientos de nombre de la Library of Congress (DACS 10.1). El título es público una vez publicado el registro, así que omita lo que no deba mostrarse, como la fecha de nacimiento de una persona viva o la dirección de una familia.",
  "admin.records.name_composer.surname_or_the_one_name": "Apellido, o el nombre único",
  "admin.records.name_composer.name": "Nombre",
  "admin.records.name_composer.forenames": "Nombres de pila",
  "admin.records.name_composer.fuller_form_of_initials": "Forma completa de las iniciales",
  "admin.records.name_composer.thomas_for_t": "Thomas, para T.",
  "admin.records.name_composer.title_or_epithet": "Título o epíteto",
  "admin.records.name_composer.jr_captain_king_of_england": "Jr., Capitán, Rey de Inglaterra",
  "admin.records.name_composer.subordinate_units": "Unidades subordinadas",
  "admin.records.name_composer.one_per_line_from_the": "Una por línea, de la más alta hacia abajo.",
  "admin.records.name_composer.dates": "Fechas",
  "admin.records.name_composer.1880_1950_1946_active_1890":
    "1880-1950, 1946-, active 1890, o EDTF como 1880/1950.",
  "admin.records.name_composer.place": "Lugar",
  "admin.records.name_composer.prominent_member": "Miembro destacado",
  "admin.records.name_composer.type_the_name_to_see":
    "Escriba el nombre para ver el encabezamiento.",
  "admin.records.name_composer.use_as_the_title": "Usar como título",
  "admin.records.name_composer.close": "Cerrar",
  "admin.records.name_composer.reads_name": "Se lee: {name}",
  "admin.records.proposal_queue.loading_the_change": "Cargando el cambio…",
  "admin.records.proposal_queue.the_change_or_its_record":
    "El cambio o su registro ya no se puede leer: ya se decidió, o el registro se movió o se eliminó.",
  "admin.records.proposal_queue.this_change_can_t_be":
    "No se puede mostrar este cambio: lo propuesto no es un registro. Rechácelo y pida que se proponga de nuevo.",
  "admin.records.proposal_queue.the_proposed_fields_are_the":
    "Los campos propuestos son iguales a los actuales del registro.",
  "admin.records.proposal_queue.field": "Campo",
  "admin.records.proposal_queue.now": "Ahora",
  "admin.records.proposal_queue.proposed": "Propuesto",
  "admin.records.proposal_queue.none": "(ninguno)",
  "admin.records.proposal_queue.the_change_also_sets_the":
    "El cambio también asigna estos números de ID al registro, en lugar de los que tiene ahora:",
  "admin.records.proposal_queue.no_id_numbers_at_all": "Ningún número de ID.",
  "admin.records.proposal_queue.hide_what_this_change_does": "Ocultar lo que hace este cambio",
  "admin.records.proposal_queue.show_what_this_change_does": "Mostrar lo que hace este cambio",
  "admin.records.proposal_queue.your_reason_optional": "Su motivo (opcional)",
  "admin.records.proposal_queue.approve": "Aprobar",
  "admin.records.proposal_queue.reject": "Rechazar",
  "admin.records.proposal_queue.someone_who_may_publish_on":
    "Lo aprueba o rechaza alguien que puede publicar en este sitio.",
  "admin.records.proposal_queue.you_proposed_this_change": "Usted propuso este cambio.",
  "admin.records.proposal_queue.withdraw_my_change": "Retirar mi cambio",
  "admin.records.proposal_queue.changes_waiting_for_approval": "Cambios en espera de aprobación",
  "admin.records.proposal_queue.edits_of_published_records_held":
    "Ediciones de registros publicados, retenidas hasta que las apruebe alguien que puede publicar. Aprobar publica el cambio; rechazar deja el registro como está.",
  "admin.records.proposal_queue.loading_the_changes_waiting_for":
    "Cargando los cambios en espera de aprobación…",
  "admin.records.proposal_queue.load_the_changes_again": "Volver a cargar los cambios",
  "admin.records.proposal_queue.none_of_the_changes_read":
    "Ninguno de los cambios leídos hasta ahora es de registros de este sitio.",
  "admin.records.proposal_queue.no_changes_are_waiting_for":
    "No hay cambios en espera de aprobación.",
  "admin.records.proposal_queue.more_changes_are_waiting_than":
    "Hay más cambios en espera de los que se muestran aquí.",
  "admin.records.proposal_queue.show_more_changes": "Mostrar más cambios",
  "admin.records.proposal_queue.you_don_t_have_permission_to":
    "No tiene permiso para aprobar ni rechazar cambios aquí.",
  "admin.records.proposal_queue.the_record_has_changed_since_this":
    "El registro cambió desde que se propuso esto, así que no se puede aplicar y se cerró. Pida que se proponga de nuevo.",
  "admin.records.proposal_queue.someone_has_already_decided_this_change":
    "Alguien ya decidió sobre este cambio.",
  "admin.records.proposal_queue.the_person_who_proposed_this_change":
    "La persona que propuso este cambio ya no puede editar este registro, así que no se puede aprobar. Rechácelo; si el cambio es correcto, propóngalo usted.",
  "admin.records.proposal_queue.this_change_is_no_longer_here":
    "Este cambio ya no está aquí: ya se decidió, o su registro se movió o se eliminó.",
  "admin.records.proposal_queue.the_change_can_t_be_applied":
    "El cambio no se puede aplicar tal como se propuso: el registro o sus reglas cambiaron desde entonces. Rechácelo y pida que se proponga de nuevo.",
  "admin.records.proposal_queue.current": "Actual",
  "admin.records.proposal_queue.former": "Anterior",
  "admin.records.proposal_queue.the_change_couldn_t_be_loaded":
    "No se pudo cargar el cambio. {problem}",
  "admin.records.proposal_queue.the_record_has_been_saved_since":
    "El registro se guardó después de que se propuso esto (está en la versión {version}; el cambio partió de la versión {baseVersion}), así que no se puede aplicar el cambio. Abajo se muestra lo que cambiaría en el registro tal como está ahora. Rechácelo y pida que se proponga de nuevo.",
  "admin.records.proposal_queue.what_the_change_of_title_would":
    "Lo que cambiaría la modificación de {title}",
  "admin.records.proposal_queue.what_the_change_of_title_does": "Lo que hace el cambio de {title}",
  "admin.records.proposal_queue.only_the_person_who_proposed_a":
    "Solo quien propuso un cambio puede retirarlo.",
  "admin.records.proposal_queue.this_change_has_already_been_decided":
    "Este cambio ya se decidió o se retiró.",
  "admin.records.proposal_queue.a_deleted_record": "Un registro eliminado",
  "admin.records.proposal_queue.approved_and_published_the_change_of":
    "Aprobado y publicado: el cambio de {title}.",
  "admin.records.proposal_queue.rejected_the_change_of_title_the":
    "Rechazado: el cambio de {title}. El registro queda como estaba.",
  "admin.records.proposal_queue.withdrawn_your_change_of_title_the":
    "Retirado: su cambio de {title}. El registro queda como estaba.",
  "admin.records.proposal_queue.proposed_proposed_at_from_version_base":
    "Propuesto el {proposedAt}, a partir de la versión {baseVersion}.",
  "admin.records.proposal_queue.reason_given_reason": "Motivo indicado: {reason}",
  "admin.records.proposal_queue.decide_the_change_of_title": "Decidir sobre el cambio de {title}",
  "admin.records.proposal_queue.your_change_of_title": "Su cambio de {title}",
  "admin.records.proposal_queue.the_next_changes_couldn_t_be":
    "No se pudieron cargar los siguientes cambios. {problem}",
  "admin.records.proposal_queue.none_of_the_next_changes_are":
    "Ninguno de los siguientes cambios es de registros de este sitio.",
  "admin.records.proposal_queue.n_more_changes_shown":
    "{added, plural, one {Se muestra # cambio más} other {Se muestran # cambios más}}.",
  "admin.records.proposal_queue.the_changes_couldn_t_be_loaded":
    "No se pudieron cargar los cambios. {problem}",
  "admin.records.quick_capture.loading": "Cargando…",
  "admin.records.quick_capture.open_the_full_record": "Abrir el registro completo",
  "admin.records.quick_capture.photos_are_added_here_to":
    "Aquí solo se agregan fotos a objetos y unidades archivísticas. Abra el registro para agregar sus archivos.",
  "admin.records.quick_capture.you_may_not_add_photos": "No puede agregar fotos a este registro.",
  "admin.records.quick_capture.quick_capture": "Captura rápida",
  "admin.records.quick_capture.add_photos_to_a_record": "Agregar fotos a un registro",
  "admin.records.quick_capture.id_number_or_title": "Número de ID o título",
  "admin.records.quick_capture.find": "Buscar",
  "admin.records.quick_capture.nothing_found_try_another_number":
    "No se encontró nada. Pruebe con otro número o empiece un borrador nuevo.",
  "admin.records.quick_capture.records_found": "Registros encontrados",
  "admin.records.quick_capture.no_template_allows_scans_and":
    "Ninguna plantilla permite digitalizaciones ni grabaciones, así que todavía no se pueden agregar fotos.",
  "admin.records.quick_capture.take_photos": "Tomar fotos",
  "admin.records.quick_capture.start_a_new_draft": "Empezar un borrador nuevo",
  "admin.records.quick_capture.you_may_not_add_records":
    "No puede agregar registros en este sitio.",
  "admin.records.quick_capture.what_is_it": "¿Qué es?",
  "admin.records.quick_capture.choose_a_record_type": "Elija un tipo de registro",
  "admin.records.quick_capture.title": "Título",
  "admin.records.quick_capture.save_the_draft": "Guardar el borrador",
  "admin.records.quick_capture.untitled_file": "Archivo sin título",
  "admin.records.quick_capture.n_files_were_empty_and_not":
    "{empty, plural, one {# archivo estaba vacío y no se conservó} other {# archivos estaban vacíos y no se conservaron}}.",
  "admin.records.quick_capture.n_photos_are_kept_on_this":
    "{kept, plural, one {# foto se conserva en este teléfono hasta que se envíe} other {# fotos se conservan en este teléfono hasta que se envíen}}.",
  "admin.records.quick_capture.the_server_can_t_be_reached":
    "No se puede conectar con el servidor, así que este borrador se conserva en este teléfono y se enviará cuando vuelva la señal. Ya puede tomar sus fotos.",
  "admin.records.quick_capture.saved_as_a_draft_take_its":
    "Guardado como borrador. Tome sus fotos abajo.",
  "admin.records.quick_capture.photos_and_a_few_details_from":
    "Fotos y algunos datos desde el depósito, para {siteName}. Todo lo que agregue aquí empieza como borrador.",
  "admin.records.quick_capture.title_chosen": "{title} (elegido)",
  "admin.records.quick_capture.name_a_new_draft_kept_on":
    "{name} (un borrador nuevo, guardado en este teléfono hasta que se envíe)",
  "admin.records.rapid_entry.loading": "Cargando…",
  "admin.records.rapid_entry.rapid_entry_adds_records_below":
    "La entrada rápida agrega registros debajo de una unidad archivística.",
  "admin.records.rapid_entry.no_template_here_applies_to":
    "Ninguna plantilla de aquí se aplica a unidades archivísticas.",
  "admin.records.rapid_entry.one_row_per_file_or":
    "Una fila por expediente u objeto. Cada fila se guarda como borrador. Deje una fila vacía para omitirla.",
  "admin.records.rapid_entry.template": "Plantilla",
  "admin.records.rapid_entry.new_records": "Registros nuevos",
  "admin.records.rapid_entry.row": "Fila",
  "admin.records.rapid_entry.level": "Nivel",
  "admin.records.rapid_entry.result": "Resultado",
  "admin.records.rapid_entry.saved": "Guardado",
  "admin.records.rapid_entry.looks_right": "Se ve bien",
  "admin.records.rapid_entry.add_five_rows": "Agregar cinco filas",
  "admin.records.rapid_entry.check": "Revisar",
  "admin.records.rapid_entry.save_the_rows_as_drafts": "Guardar las filas como borradores",
  "admin.records.rapid_entry.working": "Procesando…",
  "admin.records.rapid_entry.file": "Expediente",
  "admin.records.rapid_entry.item": "Objeto",
  "admin.records.rapid_entry.subseries": "Subserie",
  "admin.records.rapid_entry.series": "Serie",
  "admin.records.rapid_entry.box": "Caja",
  "admin.records.rapid_entry.folder": "Carpeta",
  "admin.records.rapid_entry.title": "Título",
  "admin.records.rapid_entry.saved_n_drafts":
    "{saved, plural, one {Se guardó # borrador} other {Se guardaron # borradores}}.",
  "admin.records.rapid_entry.n_rows_still_need_work":
    "{left, plural, one {# fila} other {# filas}} todavía {left, plural, one {necesita} other {necesitan}} correcciones.",
  "admin.records.rapid_entry.back_to_title": "Volver a {title}",
  "admin.records.rapid_entry.add_records_below_title": "Agregar registros debajo de {title}",
  "admin.records.rapid_entry.fill_down": "Rellenar hacia abajo",
  "admin.records.rapid_entry.level_row_value": "Nivel, fila {value}",
  "admin.records.rapid_entry.label_row_value": "{label}, fila {value}",
  "admin.records.record_editor.loading_the_record": "Cargando el registro…",
  "admin.records.record_editor.record_not_found": "No se encontró el registro",
  "admin.records.record_editor.record_not_loaded": "No se cargó el registro",
  "admin.records.record_editor.there_is_no_such_record":
    "No existe ese registro, o no es uno que usted pueda abrir.",
  "admin.records.record_editor.back_to_item_records": "Volver a los registros de objetos",
  "admin.records.record_editor.another_site": "otro sitio",
  "admin.records.record_editor.open_it_there": "Abrirlo allí",
  "admin.records.record_editor.loading": "Cargando…",
  "admin.records.record_editor.catalog_an_item": "Catalogar un objeto",
  "admin.records.record_editor.your_role_on_this_site":
    "Su rol en este sitio no incluye crear registros.",
  "admin.records.record_editor.choose_what_you_are_cataloging":
    "Elija lo que va a catalogar. El formulario pedirá entonces lo que ese tipo de registro necesita.",
  "admin.records.record_editor.kind_of_record": "Clase de registro",
  "admin.records.record_editor.record_type": "Tipo de registro",
  "admin.records.record_editor.optional_your_organization_s_own":
    "Opcional: los tipos propios de su organización, como Fotografía o Historia oral.",
  "admin.records.record_editor.there_is_no_template_for":
    "Todavía no hay una plantilla para esta clase de registro. Un administrador del sistema agrega las plantillas.",
  "admin.records.record_editor.template": "Plantilla",
  "admin.records.record_editor.the_fields_the_record_has": "Los campos que tiene el registro.",
  "admin.records.record_editor.start_cataloging": "Empezar a catalogar",
  "admin.records.record_editor.status": "Estado",
  "admin.records.record_editor.save_or_discard_your_changes":
    "Guarde o descarte sus cambios antes de cambiar el estado.",
  "admin.records.record_editor.publish_a_unit_that_was":
    "¿Publicar una unidad que se marcó como solo para el personal?",
  "admin.records.record_editor.the_finding_aid_this_unit":
    "El instrumento de descripción del que se importó esta unidad la marcó como solo para el personal. Su título, fechas, nombres, identificadores y enlaces están en campos comunes, así que al publicarla aparecerán en el sitio público. Su confirmación se conserva en el historial del registro con su nombre.",
  "admin.records.record_editor.this_record_is_published_but":
    "Este registro está publicado, pero ningún sitio público lo muestra todavía: su plantilla no tiene una correspondencia Dublin Core que le sirva.",
  "admin.records.record_editor.if_you_publish_this_record":
    "Si publica este registro, ningún sitio público lo mostrará todavía: su plantilla no tiene una correspondencia Dublin Core que le sirva.",
  "admin.records.record_editor.leave_without_saving": "¿Salir sin guardar?",
  "admin.records.record_editor.you_have_changes_to_this":
    "Tiene cambios sin guardar en este registro.",
  "admin.records.record_editor.propose_this_change_for_review":
    "¿Proponer este cambio para revisión?",
  "admin.records.record_editor.this_record_is_published_and":
    "Este registro está publicado, y esta organización revisa los cambios antes de que lleguen al sitio público. Su cambio no se guardó. Propóngalo y alguien que puede publicar aquí lo aprobará o rechazará; hasta entonces, el registro publicado queda como está y sus cambios permanecen en esta pantalla.",
  "admin.records.record_editor.why_this_change_is_needed":
    "Por qué se necesita este cambio (opcional)",
  "admin.records.record_editor.the_reviewer_sees_this_with":
    "El revisor ve esto junto con su cambio.",
  "admin.records.record_editor.reload_the_latest_version":
    "Volver a cargar la versión más reciente",
  "admin.records.record_editor.keep_my_changes_on_screen": "Dejar mis cambios en pantalla",
  "admin.records.record_editor.reloading_discards_your_changes_to":
    "Al volver a cargar se descartan sus cambios. Para conservarlos, cópielos primero, vuelva a cargar y hágalos de nuevo.",
  "admin.records.record_editor.this_record_s_template_can":
    "No se puede leer la plantilla de este registro, así que sus campos no se pueden editar aquí.",
  "admin.records.record_editor.record": "Registro",
  "admin.records.record_editor.you_can_read_this_record":
    "Puede leer este registro. Su rol no incluye editarlo.",
  "admin.records.record_editor.title_required": "Título (obligatorio)",
  "admin.records.record_editor.level_required": "Nivel (obligatorio)",
  "admin.records.record_editor.fonds_holds_everything_from_one":
    "El fondo reúne todo lo que proviene de una misma fuente; la serie, la colección, el expediente y el objeto van debajo.",
  "admin.records.record_editor.filed_under_record_id": "Ubicado dentro de (ID del registro)",
  "admin.records.record_editor.the_id_of_the_unit":
    "El ID de la unidad que contiene a esta. Déjelo vacío si es un fondo.",
  "admin.records.record_editor.filed_in_collection_record_id":
    "Incluido en la colección (ID del registro)",
  "admin.records.record_editor.the_id_of_the_one":
    "El ID de la única colección, serie, expediente o fondo al que pertenece este objeto. Déjelo vacío si no pertenece a ninguno. La pantalla Colecciones y el archivado por lotes también ubican objetos.",
  "admin.records.record_editor.file_type_required": "Tipo de archivo (obligatorio)",
  "admin.records.record_editor.the_media_type_such_as":
    "El tipo de medio, como image/tiff o audio/wav.",
  "admin.records.record_editor.scan_of_record_id": "Digitalización de (ID del registro)",
  "admin.records.record_editor.the_id_of_the_record":
    "El ID del registro del que este archivo es una digitalización o grabación, si corresponde.",
  "admin.records.record_editor.open_the_item_this_is":
    "Abrir el objeto del que esta es una digitalización",
  "admin.records.record_editor.person_family_or_organization": "Persona, familia u organización",
  "admin.records.record_editor.latitude": "Latitud",
  "admin.records.record_editor.decimal_degrees_such_as_29": "Grados decimales, como 29.46.",
  "admin.records.record_editor.longitude": "Longitud",
  "admin.records.record_editor.decimal_degrees_such_as_95": "Grados decimales, como -95.05.",
  "admin.records.record_editor.show_all_fields": "Mostrar todos los campos",
  "admin.records.record_editor.this_record_is_published_when":
    "Este registro está publicado. Cuando guarde, sus cambios aparecerán de inmediato en el sitio público.",
  "admin.records.record_editor.save_as_a_draft": "Guardar como borrador",
  "admin.records.record_editor.save_and_update_the_public": "Guardar y actualizar el sitio público",
  "admin.records.record_editor.save_changes": "Guardar los cambios",
  "admin.records.record_editor.discard_changes": "Descartar los cambios",
  "admin.records.record_editor.working": "Procesando…",
  "admin.records.record_editor.duplicate_this_record": "Duplicar este registro",
  "admin.records.record_editor.a_new_draft_with_the":
    "Un borrador nuevo con los mismos campos, sin identificadores ni archivos.",
  "admin.records.record_editor.delete_this_record": "Eliminar este registro",
  "admin.records.record_editor.a_published_record_must_be":
    "Primero hay que retirar un registro publicado.",
  "admin.records.record_editor.delete_this_record_2": "¿Eliminar este registro?",
  "admin.records.record_editor.it_disappears_from_the_catalog":
    "Desaparece del catálogo. Su historial se conserva, pero solo un administrador del sistema puede verlo.",
  "admin.records.record_editor.add_many_records_below_this":
    "Agregar muchos registros debajo de este",
  "admin.records.record_editor.the_finding_aid_this_unit_was":
    "El instrumento de descripción del que se importó esta unidad la marcó como solo para el personal. Su título, fechas, nombres, identificadores y enlaces están en campos comunes, que el sitio público muestra una vez publicada: léala por completo antes de publicarla.",
  "admin.records.record_editor.a_unit_above_this_one_was":
    "Una unidad superior a esta se marcó como solo para el personal en el instrumento de descripción del que se importó, y nadie ha confirmado todavía haberla leído. Esta unidad no se puede publicar hasta que aquella se haya publicado una vez, con la confirmación.",
  "admin.records.record_editor.published_but_no_public_site_shows":
    "Publicado, pero ningún sitio público lo muestra todavía: su plantilla no tiene una correspondencia Dublin Core que le sirva.",
  "admin.records.record_editor.sent_for_review": "Enviado a revisión.",
  "admin.records.record_editor.returned_to_draft": "Devuelto a borrador.",
  "admin.records.record_editor.published_it_is_on_the_public":
    "Publicado. Ya está en el sitio público.",
  "admin.records.record_editor.unpublished_it_is_off_the_public":
    "Retirado. Ya no está en los sitios públicos.",
  "admin.records.record_editor.the_record_couldn_t_be_loaded":
    "No se pudo cargar el registro. {problem}",
  "admin.records.record_editor.this_record_lives_on_what": "Este registro está en {what}.",
  "admin.records.record_editor.this_screen_couldn_t_be_loaded":
    "No se pudo cargar esta pantalla. {problem}",
  "admin.records.record_editor.item_records": "Registros de objetos",
  "admin.records.record_editor.no_type": "Sin tipo",
  "admin.records.record_editor.the_fields_couldn_t_be_checked":
    "No se pudieron revisar los campos. {problem}",
  "admin.records.record_editor.not_saved_yet_fix_the_problems":
    "Todavía no se guardó: corrija los problemas marcados junto a los campos.",
  "admin.records.record_editor.saved_as_a_draft": "Guardado como borrador.",
  "admin.records.record_editor.saved_the_public_site_shows_the":
    "Guardado. El sitio público ya muestra el cambio.",
  "admin.records.record_editor.saved": "Guardado.",
  "admin.records.record_editor.id_numbers_n": "Números de ID ({n})",
  "admin.records.record_editor.not_saved_changes_to_this_published":
    "No se guardó: los cambios a este registro publicado se revisan antes de publicarse.",
  "admin.records.record_editor.not_saved_fix_the_problems_marked":
    "No se guardó: corrija los problemas marcados junto a los campos.",
  "admin.records.record_editor.not_saved_problem": "No se guardó. {problem}",
  "admin.records.record_editor.proposed_for_review_the_published_record":
    "Propuesto para revisión. El registro publicado queda como está hasta que alguien que puede publicar apruebe su cambio. Puede retirarlo en la página Revisión.",
  "admin.records.record_editor.a_change_of_this_record_is":
    "Ya hay un cambio de este registro en espera de revisión. Retírelo en la página Revisión, o espere a que se decida, y luego proponga este.",
  "admin.records.record_editor.showing_the_latest_saved_version_your":
    "Se muestra la última versión guardada. Sus cambios se descartaron.",
  "admin.records.record_editor.can_t_publish_yet": "Todavía no se puede publicar:",
  "admin.records.record_editor.which_didn_t_work": "{which} no funcionó:",
  "admin.records.record_editor.this_is_a_new_draft_copied":
    "Este es un borrador nuevo copiado del registro guardado, sin sus identificadores ni archivos.",
  "admin.records.record_editor.the_record_was_deleted": "Se eliminó el registro.",
  "admin.records.record_editor.not_deleted_found": "No se eliminó: {found}",
  "admin.records.record_editor.not_deleted_problem": "No se eliminó. {problem}",
  "admin.records.record_editor.new_record": "Registro nuevo",
  "admin.records.record_editor.version_version": "Versión {version}",
  "admin.records.record_editor.staff_only_unit_you_will_be":
    "{STAFF_ONLY_UNIT} Se le pedirá que confirme que la leyó cuando la publique.",
  "admin.records.record_editor.staff_only_unit_someone_who_may":
    "{STAFF_ONLY_UNIT} Primero, alguien que puede publicar tiene que confirmar que la leyó.",
  "admin.records.record_editor.i_have_read_it_publish": "La leí. Publicar",
  "admin.records.record_editor.don_t_publish": "No publicar",
  "admin.records.record_editor.what_someone_who_may_change_templates":
    "{what} Alguien que puede cambiar las plantillas puede corregirlo en Configuración, Plantillas.",
  "admin.records.record_editor.leave_and_discard_my_changes": "Salir y descartar mis cambios",
  "admin.records.record_editor.stay_on_this_record": "Permanecer en este registro",
  "admin.records.record_editor.propose_this_change": "Proponer este cambio",
  "admin.records.record_editor.not_now": "Ahora no",
  "admin.records.record_editor.someone_else_changed_this_record_since":
    "Otra persona cambió este registro después de que usted lo abrió{what}. No se sobrescribió nada, y sus cambios de aquí no están guardados.",
  "admin.records.record_editor.showing_every_field_the_screen_form":
    "Se muestran todos los campos. El formulario {screen} muestra {fields, number} de ellos.",
  "admin.records.record_editor.showing_the_screen_form_other_fields":
    "Se muestra el formulario {screen}. Los demás campos conservan sus valores.",
  "admin.records.record_editor.show_the_screen_form": "Mostrar el formulario {screen}",
  "admin.records.record_editor.delete_the_record": "Eliminar el registro",
  "admin.records.record_editor.restored_the_record_is_now_at":
    "Restaurado. El registro ahora está en la versión {version}.",
  "admin.records.track_holds.title": "Cambios de subtítulos en espera de aprobación",
  "admin.records.track_holds.lead":
    "Se cambiaron subtítulos, descripciones o capítulos en grabaciones publicadas. El sitio público sigue mostrando los que tiene hasta que se apruebe un cambio.",
  "admin.records.track_holds.more":
    "Hay más cambios en espera de los que muestra esta página. Decida primero sobre estos.",
  "admin.records.track_holds.kind_captions": "subtítulos para sordos",
  "admin.records.track_holds.kind_subtitles": "subtítulos",
  "admin.records.track_holds.kind_descriptions": "descripciones de audio",
  "admin.records.track_holds.kind_chapters": "capítulos",
  "admin.records.track_holds.track": "{kind} «{label}»",
  "admin.records.track_holds.track_in": "{kind} «{label}» ({language})",
  "admin.records.track_holds.asked_add": "Agregar {track} a {file}. Solicitado: {when}.",
  "admin.records.track_holds.asked_replace": "Cambiar {track} en {file}. Solicitado: {when}.",
  "admin.records.track_holds.asked_remove": "Quitar {track} de {file}. Solicitado: {when}.",
  "admin.records.track_holds.show_words": "Mostrar el texto propuesto",
  "admin.records.track_holds.hide_words": "Ocultar el texto propuesto",
  "admin.records.track_holds.proposed_words": "Texto propuesto",
  "admin.records.track_holds.approve": "Aprobar",
  "admin.records.track_holds.reject": "Rechazar",
  "admin.records.track_holds.withdraw": "Retirar",
  "admin.records.track_holds.approve_named": "Aprobar {track}",
  "admin.records.track_holds.reject_named": "Rechazar {track}",
  "admin.records.track_holds.withdraw_named": "Retirar {track}",
  "admin.records.track_holds.done_approve":
    "Aprobado: {track}. El sitio público ya muestra el cambio.",
  "admin.records.track_holds.done_reject":
    "Rechazado: {track}. El sitio público queda como estaba.",
  "admin.records.track_holds.done_withdraw":
    "Retirado: {track}. El sitio público queda como estaba.",
  "admin.records.track_holds.someone_decides":
    "Lo aprueba o rechaza alguien que puede publicar este registro.",
  "admin.records.track_holds.not_permitted":
    "No tiene permiso para aprobar ni rechazar este cambio.",
  "admin.records.track_holds.not_waiting":
    "Esto ya no está en espera: se decidió, o su grabación ya no existe.",
  "admin.records.track_holds.held_add":
    "{label} está en espera de aprobación. El sitio público lo mostrará cuando se apruebe.",
  "admin.records.track_holds.held_remove":
    "La eliminación de {label} está en espera de aprobación. El sitio público lo muestra hasta entonces.",
  "admin.records.recording_player.link_to_this_moment": "Enlace a este momento",
  "admin.records.recording_player.close_the_player": "Cerrar el reproductor",
  "admin.records.recording_player.chapters": "Capítulos",
  "admin.records.recording_player.no_captions_yet_a_transcript":
    "Todavía no hay subtítulos: aquí aparecerá una transcripción cuando se agreguen.",
  "admin.records.recording_player.transcript": "Transcripción",
  "admin.records.recording_player.search_the_transcript": "Buscar en la transcripción",
  "admin.records.recording_player.captions_subtitles_and_chapters": "Subtítulos y capítulos",
  "admin.records.recording_player.none_yet": "Todavía no hay ninguno.",
  "admin.records.recording_player.remove": "Quitar",
  "admin.records.recording_player.kind": "Clase",
  "admin.records.recording_player.language": "Idioma",
  "admin.records.recording_player.a_language_tag_such_as":
    "Una etiqueta de idioma, como en, es o es-MX.",
  "admin.records.recording_player.label": "Etiqueta",
  "admin.records.recording_player.or_type_or_paste_them": "O escríbalos o péguelos",
  "admin.records.recording_player.webvtt_a_webvtt_line_then":
    "WebVTT: una línea WEBVTT y luego los tiempos de cada línea (00:01.000 --> 00:04.000) y su texto.",
  "admin.records.recording_player.add": "Agregar",
  "admin.records.recording_player.captions": "Subtítulos para sordos",
  "admin.records.recording_player.subtitles": "Subtítulos",
  "admin.records.recording_player.audio_descriptions": "Descripciones de audio",
  "admin.records.recording_player.copied_a_link_to_clock_link":
    "Se copió un enlace a {clock}: {link}",
  "admin.records.recording_player.a_link_to_clock_link": "Un enlace a {clock}: {link}",
  "admin.records.recording_player.playing_file": "Reproduciendo {file}",
  "admin.records.recording_player.the_captions_couldn_t_be_loaded":
    "No se pudieron cargar los subtítulos. {problem}",
  "admin.records.recording_player.shown_number_of_lines_number_lines":
    "{shown, number} de {lines, number} líneas.",
  "admin.records.recording_player.that_file_is_larger_than_captions":
    "Ese archivo es más grande de lo permitido para subtítulos (512 KB).",
  "admin.records.recording_player.added_label": "Se agregó {label}.",
  "admin.records.recording_player.nothing_was_added_problem": "No se agregó nada. {problem}",
  "admin.records.recording_player.removed_track": "Se quitó {track}.",
  "admin.records.recording_player.track_wasn_t_removed_problem": "No se quitó {track}. {problem}",
  "admin.records.recording_player.remove_label": "Quitar {label}",
  "admin.records.recording_player.a_web_vtt_vtt_or_sub": "Un archivo WebVTT (.vtt) o SubRip (.srt)",
  "admin.records.recording_player.n_chapters":
    "{count, plural, one {# capítulo} other {# capítulos}}",
  "admin.records.recording_player.n_lines": "{count, plural, one {# línea} other {# líneas}}",
  "admin.records.review_queue.waiting_for_review": "En espera de revisión",
  "admin.records.review_queue.records_someone_has_sent_for":
    "Registros que alguien envió a revisión. Abra uno, revíselo y luego publíquelo o devuélvalo a borrador.",
  "admin.records.review_queue.loading_the_records_waiting_for":
    "Cargando los registros en espera de revisión…",
  "admin.records.review_queue.only_people_who_may_publish":
    "Solo las personas que pueden publicar ven esta lista. Sus registros están en Registros de objetos.",
  "admin.records.review_queue.load_the_list_again": "Volver a cargar la lista",
  "admin.records.review_queue.nothing_is_waiting_for_review": "No hay nada en espera de revisión.",
  "admin.records.review_queue.title": "Título",
  "admin.records.review_queue.kind": "Clase",
  "admin.records.review_queue.site": "Sitio",
  "admin.records.review_queue.last_changed": "Último cambio",
  "admin.records.review_queue.pages": "Páginas",
  "admin.records.review_queue.previous_page": "Página anterior",
  "admin.records.review_queue.next_page": "Página siguiente",
  "admin.records.review_queue.n2_files_were_added_after_it":
    "{n, plural, one {# archivo se agregó después de enviarlo a revisión: revíselo antes de publicar.} other {{n2} archivos se agregaron después de enviarlo a revisión: revíselos antes de publicar.}}",
  "admin.records.review_queue.no_site": "Sin sitio",
  "admin.records.review_queue.another_site": "Otro sitio",
  "admin.records.review_queue.the_list_couldn_t_be_loaded": "No se pudo cargar la lista. {problem}",
  "admin.records.review_queue.records_waiting_for_review_page_pages":
    "Registros en espera de revisión, página {pages, number}",
  "admin.records.rights_guide.what_do_these_mean": "¿Qué significan?",
  "admin.records.rights_guide.of_choice": "de {choice}",
  "admin.records.rights_guide.full_definition_span_opens_in_a":
    "Definición completa{span} (se abre en una pestaña nueva)",
  "admin.records.rights_guide.creative_commons": "Creative Commons",
  "admin.records.model.millimetres_mm": "milímetros (mm)",
  "admin.records.model.centimetres_cm": "centímetros (cm)",
  "admin.records.model.metres_m": "metros (m)",
  "admin.records.model.inches_in": "pulgadas (in.)",
  "admin.records.model.feet_ft": "pies (ft)",
  "admin.records.model.grams_g": "gramos (g)",
  "admin.records.model.kilograms_kg": "kilogramos (kg)",
  "admin.records.model.ounces_oz": "onzas (oz)",
  "admin.records.model.pounds_lb": "libras (lb)",
  "admin.records.model.millilitres_ml": "mililitros (ml)",
  "admin.records.model.litres_l": "litros (l)",
  "admin.records.model.object": "Objeto",
  "admin.records.model.archival_unit_fonds_series_file":
    "Unidad archivística (fondo, serie, expediente…)",
  "admin.records.model.scan_or_recording": "Digitalización o grabación",
  "admin.records.model.person_family_or_organization": "Persona, familia u organización",
  "admin.records.model.place": "Lugar",
  "admin.records.model.event": "Evento",
  "admin.records.model.draft": "Borrador",
  "admin.records.model.ready_for_review": "Listo para revisión",
  "admin.records.model.published": "Publicado",
  "admin.records.model.withdrawn": "Retirado",
  "admin.records.model.title": "Título",
  "admin.records.model.site": "Sitio",
  "admin.records.model.template": "Plantilla",
  "admin.records.model.record_type": "Tipo de registro",
  "admin.records.model.status": "Estado",
  "admin.records.model.level": "Nivel",
  "admin.records.model.filed_under": "Ubicado dentro de",
  "admin.records.model.file_type": "Tipo de archivo",
  "admin.records.model.scan_of": "Digitalización de",
  "admin.records.model.map_position": "Posición en el mapa",
  "admin.records.model.id_numbers_name": "Números de ID ({name})",
  "admin.records.model.name": "Nombre",
  "admin.records.model.link_uri": "Enlace (URI)",
  "admin.records.model.vocabulary": "Vocabulario",
  "admin.records.model.web_address": "Dirección web",
  "admin.records.model.note": "Nota",
  "admin.records.model.record_id": "ID del registro",
  "admin.records.model.relationship_type_its_key": "Tipo de relación (su clave)",
  "admin.records.model.role_for_example_photographer": "Rol (por ejemplo, fotógrafo)",
  "admin.records.model.date_of_the_link": "Fecha del vínculo",
  "admin.records.model.size": "Tamaño",
  "admin.records.model.second_size_optional": "Segunda medida (opcional)",
  "admin.records.model.third_size_optional": "Tercera medida (opcional)",
  "admin.records.model.unit": "Unidad",
  "admin.records.model.amount": "Importe",
  "admin.records.model.currency_three_letters_such_as_usd": "Moneda (tres letras, como USD)",
  "admin.records.model.hours": "Horas",
  "admin.records.model.minutes": "Minutos",
  "admin.records.model.seconds": "Segundos",
  "admin.records.model.latitude_90_to_90": "Latitud (-90 a 90)",
  "admin.records.model.longitude_180_to_180": "Longitud (-180 a 180)",
  "admin.records.model.send_for_review": "Enviar a revisión",
  "admin.records.model.return_to_draft": "Devolver a borrador",
  "admin.records.model.publish": "Publicar",
  "admin.records.model.unpublish": "Retirar",
  "admin.records.model.this_organization_reviews_records_before_they":
    "Esta organización revisa los registros antes de publicarlos: envíelo primero a revisión.",
  "admin.records.model.saved": "Guardado",
  "admin.records.model.deleted": "Eliminado",
  "admin.records.model.restored_after_deletion": "Restaurado después de eliminarse",
  "admin.records.model.sent_for_review": "Enviado a revisión",
  "admin.records.model.returned_to_draft": "Devuelto a borrador",
  "admin.records.model.unpublished": "Retirado",
  "admin.records.model.kind": "Clase",
  "admin.records.model.number_type": "Tipo de número",
  "admin.records.model.number": "Número",
  "admin.records.capture_queue.this_browser_couldn_t_keep_it":
    "Este navegador no pudo conservarlo.",
  "admin.records.capture_queue.this_browser_couldn_t_send_it": "este navegador no pudo enviarlo.",
  "admin.records.capture_queue.the_server_didn_t_take_this":
    "El servidor no aceptó este borrador: {why}",
  "admin.records.capture_queue.its_record_couldn_t_be_made": "No se pudo crear su registro: {why}",
  "admin.records.capture_queue.its_record_was_made_but_the":
    "Se creó su registro, pero no se aceptó la foto: {why}",
  "admin.records.capture_queue.its_new_draft_was_deleted_before":
    "su borrador nuevo se eliminó antes de enviarse.",
  "admin.records.rights_choices.cc_code_4_0_name": "CC {code} 4.0: {name}",
  "admin.records.rights_choices.only_for_work_the_organization_owns":
    "Solo para obras cuyos derechos son de la organización.",
  "admin.records.rights_choices.in_copyright": "Con derechos de autor",
  "admin.records.rights_choices.still_under_copyright_the_public_needs":
    "Todavía protegido por derechos de autor. El público necesita permiso del titular para reutilizarlo más allá de lo que permite la ley.",
  "admin.records.rights_choices.in_copyright_eu_orphan_work":
    "Con derechos de autor: obra huérfana de la UE",
  "admin.records.rights_choices.a_european_union_legal_status_for":
    "Una condición jurídica de la Unión Europea para obras protegidas cuyos titulares no se pueden localizar. Rara vez se usa fuera de la UE.",
  "admin.records.rights_choices.in_copyright_educational_use_permitted":
    "Con derechos de autor: se permite el uso educativo",
  "admin.records.rights_choices.under_copyright_but_the_rights_holder":
    "Protegido por derechos de autor, pero el titular permite el uso educativo sin pedir permiso. Otros usos requieren permiso.",
  "admin.records.rights_choices.in_copyright_non_commercial_use_permitted":
    "Con derechos de autor: se permite el uso no comercial",
  "admin.records.rights_choices.under_copyright_but_the_rights_holder_2":
    "Protegido por derechos de autor, pero el titular permite el uso no comercial sin pedir permiso. El uso comercial requiere permiso.",
  "admin.records.rights_choices.in_copyright_rights_holder_s_unlocatable":
    "Con derechos de autor: titular no localizable o no identificable",
  "admin.records.rights_choices.under_copyright_but_after_a_real":
    "Protegido por derechos de autor, pero tras una búsqueda real no se pudo encontrar ni identificar al titular.",
  "admin.records.rights_choices.no_copyright_contractual_restrictions":
    "Sin derechos de autor: restricciones contractuales",
  "admin.records.rights_choices.not_under_copyright_but_an_agreement":
    "No está protegido por derechos de autor, pero un acuerdo (por ejemplo, con el donante) limita su uso.",
  "admin.records.rights_choices.no_copyright_non_commercial_use_only":
    "Sin derechos de autor: solo uso no comercial",
  "admin.records.rights_choices.not_under_copyright_but_because_of":
    "No está protegido por derechos de autor, pero, debido al acuerdo bajo el que se digitalizó, solo se permite el uso no comercial.",
  "admin.records.rights_choices.no_copyright_other_known_legal_restrictions":
    "Sin derechos de autor: otras restricciones legales conocidas",
  "admin.records.rights_choices.not_under_copyright_but_another_law":
    "No está protegido por derechos de autor, pero otra ley limita su uso (por ejemplo, la protección de la privacidad o del patrimonio cultural).",
  "admin.records.rights_choices.no_copyright_united_states":
    "Sin derechos de autor: Estados Unidos",
  "admin.records.rights_choices.in_the_public_domain_in_the":
    "De dominio público en Estados Unidos (por ejemplo, publicado antes de 1930 o una obra del gobierno federal). Cualquiera puede reutilizarlo en EE. UU.",
  "admin.records.rights_choices.copyright_not_evaluated": "Derechos de autor no evaluados",
  "admin.records.rights_choices.nobody_has_checked_the_copyright_yet":
    "Nadie ha revisado todavía los derechos de autor. Es una opción segura al catalogar; cámbiela cuando se haya investigado.",
  "admin.records.rights_choices.copyright_undetermined": "Derechos de autor sin determinar",
  "admin.records.rights_choices.it_was_looked_into_but_the":
    "Se investigó, pero no se pudo determinar la situación de los derechos de autor (por ejemplo, falta la fecha o el creador).",
  "admin.records.rights_choices.no_known_copyright": "Sin derechos de autor conocidos",
  "admin.records.rights_choices.probably_free_of_copyright_but_that":
    "Probablemente libre de derechos de autor, pero no se pudo comprobar con certeza.",
  "admin.records.rights_choices.attribution": "Atribución",
  "admin.records.rights_choices.anyone_may_reuse_adapt_and_share":
    "Cualquiera puede reutilizarlo, adaptarlo y compartirlo, incluso con fines comerciales, siempre que dé crédito al creador.",
  "admin.records.rights_choices.like_cc_by_and_anything_made":
    "Como CC BY, y todo lo que se haga a partir de él debe compartirse con la misma licencia.",
  "admin.records.rights_choices.anyone_may_share_it_unchanged_even":
    "Cualquiera puede compartirlo sin cambios, incluso con fines comerciales, dando crédito; no se permiten versiones adaptadas.",
  "admin.records.rights_choices.anyone_may_reuse_and_adapt_it":
    "Cualquiera puede reutilizarlo y adaptarlo con fines no comerciales, dando crédito.",
  "admin.records.rights_choices.non_commercial_reuse_and_adaptation_with":
    "Reutilización y adaptación no comercial con crédito, y las versiones adaptadas bajo la misma licencia.",
  "admin.records.rights_choices.the_most_restrictive_cc_license_share":
    "La licencia CC más restrictiva: compartir sin cambios, con crédito y solo con fines no comerciales.",
  "admin.records.rights_choices.cc0_1_0_public_domain_dedication":
    "CC0 1.0: Dedicación al dominio público",
  "admin.records.rights_choices.the_rights_holder_gives_up_all":
    "El titular renuncia a todos los derechos: cualquiera puede usarlo para cualquier fin, sin necesidad de dar crédito.",
  "admin.records.rights_choices.public_domain_mark_1_0": "Marca de dominio público 1.0",
  "admin.records.rights_choices.marks_a_work_as_free_of":
    "Señala que una obra está libre de derechos de autor conocidos en todo el mundo, como las obras muy antiguas.",
  "admin.records.rights_choices.choose_what_the_public_may_do":
    "Elija lo que el público puede hacer con el contenido de este registro. ¿Todavía no está seguro? Elija Derechos de autor no evaluados (CNE).",
  "admin.records.rights_choices.none_chosen": "Ninguno elegido",
  "admin.records.rights_choices.other_current": "Otro: {current}",
  "admin.records.rights_choices.known_hidden_on_this_site": "{known} (oculto en este sitio)",
  "admin.records.add_file.untitled_file": "Archivo sin título",
  "admin.records.add_file.the_file_s_scan_record_couldn":
    "No se pudo crear el registro de digitalización del archivo: {problem}",
  "admin.records.media_details.format_format": "formato {format}",
  "admin.records.photo_metadata.title_title": "título «{title}»",
  "admin.records.photo_metadata.date_date": "fecha {date}",
  "admin.records.photo_metadata.caption_what": "pie de foto «{what}»",
  "admin.records.photo_metadata.keywords_keywords_what": "palabras clave {keywords}{what}",
  "admin.records.photo_metadata.creator_creators": "creador {creators}",
  "admin.records.photo_metadata.from_the_file_parts": "Del archivo: {parts}.",
  "admin.records.photo_metadata.value_h": "{value} h",
  "admin.records.photo_metadata.value_min": "{value} min",
  "admin.records.photo_metadata.to_fixed_mbit_s": "{toFixed} Mbit/s",
  "admin.records.photo_metadata.bit_rate_kbit_s": "{bitRate} kbit/s",
  "admin.records.photo_metadata.a_browser_can_t_play_this":
    "Un navegador no puede reproducir este archivo tal como está: conviértalo primero (a MP4 con video H.264 y sonido AAC, o a MP3 si es solo sonido). Igual se almacena tal como está.",
  "admin.records.ead_import.level.fonds": "{count, plural, one {# fondo} other {# fondos}}",
  "admin.records.ead_import.level.series": "{count, plural, one {# serie} other {# series}}",
  "admin.records.ead_import.level.collection":
    "{count, plural, one {# colección} other {# colecciones}}",
  "admin.records.ead_import.level.file":
    "{count, plural, one {# expediente} other {# expedientes}}",
  "admin.records.ead_import.level.item": "{count, plural, one {# objeto} other {# objetos}}",
  "admin.records.ead_import.level.none": "ninguno",
  "admin.reports.reports.reports": "Informes",
  "admin.reports.reports.saved_reports": "Informes guardados",
  "admin.reports.reports.loading": "Cargando…",
  "admin.reports.reports.none_yet_build_one_below":
    "Todavía no hay ninguno. Cree uno abajo y guárdelo.",
  "admin.reports.reports.yours": " · suyo",
  "admin.reports.reports.yours_shared": " · suyo, compartido",
  "admin.reports.reports.organizations": " · para toda la organización",
  "admin.reports.reports.keep_for_organization": "Guardarlo para toda la organización",
  "admin.reports.reports.keep_for_organization_help":
    "Todo el personal que puede ver registros lo ve, en todos los sitios. Quienes administran las plantillas pueden cambiarlo o eliminarlo.",
  "admin.reports.reports.saved_for_organization": "Guardado para toda la organización.",
  "admin.reports.reports.shared_with_you": " · compartido con usted",
  "admin.reports.reports.build_a_report": "Crear un informe",
  "admin.reports.reports.records_of_the_type": "Registros del tipo",
  "admin.reports.reports.choose_a_record_type": "Elija un tipo de registro",
  "admin.reports.reports.each_row_is": "Cada fila es",
  "admin.reports.reports.columns": "Columnas",
  "admin.reports.reports.only_events_where": "Solo eventos donde",
  "admin.reports.reports.only_records_where": "Solo registros donde",
  "admin.reports.reports.column": "Columna",
  "admin.reports.reports.test": "Condición",
  "admin.reports.reports.value": "Valor",
  "admin.reports.reports.add_a_filter": "Agregar un filtro",
  "admin.reports.reports.sort_by": "Ordenar por",
  "admin.reports.reports.order": "Orden",
  "admin.reports.reports.count_by": "Contar por",
  "admin.reports.reports.working": "Procesando…",
  "admin.reports.reports.run_the_report": "Generar el informe",
  "admin.reports.reports.download_as_csv": "Descargar como CSV",
  "admin.reports.reports.download_as_pdf": "Descargar como PDF",
  "admin.reports.reports.keep_it": "Conservarlo",
  "admin.reports.reports.name": "Nombre",
  "admin.reports.reports.others_it_is_shared_with":
    "Las demás personas con quienes se comparte ven sus columnas y filtros, y cada una ve solo los registros que puede ver. Si se guarda desde otro sitio, se comparte con ese sitio.",
  "admin.reports.reports.save_changes": "Guardar los cambios",
  "admin.reports.reports.save_the_report": "Guardar el informe",
  "admin.reports.reports.save_as_a_new_report": "Guardar como informe nuevo",
  "admin.reports.reports.not_every_record_is_shown":
    "No se muestran todos los registros: el informe lee como máximo 10,000 registros y muestra como máximo 5,000 filas. Redúzcalo con un filtro.",
  "admin.reports.reports.counts": "Recuentos",
  "admin.reports.reports.empty": "(vacío)",
  "admin.reports.reports.is": "es",
  "admin.reports.reports.is_not": "no es",
  "admin.reports.reports.contains": "contiene",
  "admin.reports.reports.is_empty": "está vacío",
  "admin.reports.reports.is_not_empty": "no está vacío",
  "admin.reports.reports.from_date": "desde (fecha)",
  "admin.reports.reports.to_date": "hasta (fecha)",
  "admin.reports.reports.title": "Título",
  "admin.reports.reports.status": "Estado",
  "admin.reports.reports.last_changed": "Último cambio",
  "admin.reports.reports.event": "Evento",
  "admin.reports.reports.event_day": "Día del evento",
  "admin.reports.reports.event_by": "Evento realizado por",
  "admin.reports.reports.outcome": "Resultado",
  "admin.reports.reports.accession_number": "Número de ingreso",
  "admin.reports.reports.received": "Recibido",
  "admin.reports.reports.method": "Método",
  "admin.reports.reports.source": "Fuente",
  "admin.reports.reports.materials": "Materiales",
  "admin.reports.reports.deed_of_gift": "Escritura de donación",
  "admin.reports.reports.deed_signed": "Escritura firmada",
  "admin.reports.reports.records": "Registros",
  "admin.reports.reports.restrictions": "Restricciones",
  "admin.reports.reports.note": "Nota",
  "admin.reports.reports.donor": "Donante",
  "admin.reports.reports.accessions": "Ingresos",
  "admin.reports.reports.last_received": "Última recepción",
  "admin.reports.reports.contact_details_saved": "Datos de contacto guardados",
  "admin.reports.reports.loan_number": "Número de préstamo",
  "admin.reports.reports.direction": "Dirección del préstamo",
  "admin.reports.reports.lender_or_borrower": "Prestador o prestatario",
  "admin.reports.reports.begins": "Comienza",
  "admin.reports.reports.due_back": "Fecha de devolución",
  "admin.reports.reports.agreement": "Acuerdo",
  "admin.reports.reports.where_it_stands": "En qué situación está",
  "admin.reports.reports.purpose": "Finalidad",
  "admin.reports.reports.items": "Objetos",
  "admin.reports.reports.valuation": "Valoración",
  "admin.reports.reports.insurance": "Seguro",
  "admin.reports.reports.container": "Contenedor",
  "admin.reports.reports.kind": "Clase",
  "admin.reports.reports.number": "Número",
  "admin.reports.reports.barcode": "Código de barras",
  "admin.reports.reports.where": "Dónde",
  "admin.reports.reports.profile": "Perfil",
  "admin.reports.reports.assessed": "Evaluado",
  "admin.reports.reports.assessed_on": "Fecha de evaluación",
  "admin.reports.reports.assessed_by": "Evaluado por",
  "admin.reports.reports.condition": "Estado de conservación",
  "admin.reports.reports.priority": "Prioridad",
  "admin.reports.reports.processing": "Procesamiento",
  "admin.reports.reports.research_value": "Valor para la investigación",
  "admin.reports.reports.linear_feet": "Pies lineales",
  "admin.reports.reports.member": "Miembro",
  "admin.reports.reports.level": "Nivel",
  "admin.reports.reports.dues": "Cuota",
  "admin.reports.reports.joined": "Fecha de ingreso",
  "admin.reports.reports.renewed": "Renovado",
  "admin.reports.reports.ends": "Termina",
  "admin.reports.reports.saved_and_shared_with_site_name":
    "Guardado y compartido con el personal de {siteName}.",
  "admin.reports.reports.saved_for_you_only": "Guardado solo para usted.",
  "admin.reports.reports.lists_of_site_name_s_records":
    "Listas de los registros de {siteName} con las columnas que usted elija, para leer, descargar o conservar.",
  "admin.reports.reports.open_name": "Abrir {name}",
  "admin.reports.reports.delete_name": "Eliminar {name}",
  "admin.reports.reports.report_opened": "Informe: {opened}",
  "admin.reports.reports.filter_value": "Filtro {value}",
  "admin.reports.reports.remove_filter_value": "Quitar el filtro {value}",
  "admin.reports.reports.no_sorting": "Sin ordenar",
  "admin.reports.reports.a_to_z_oldest_first": "De la A a la Z, lo más antiguo primero",
  "admin.reports.reports.z_to_a_newest_first": "De la Z a la A, lo más reciente primero",
  "admin.reports.reports.no_counts": "Sin recuentos",
  "admin.reports.reports.share_with_site_name_s_staff": "Compartir con el personal de {siteName}",
  "admin.reports.reports.n_records": "{total, plural, one {# registro} other {# registros}}",
  "admin.screens.accept_invitation.this_link_can_t_be": "No se puede usar este enlace",
  "admin.screens.accept_invitation.go_to_sign_in": "Ir a iniciar sesión",
  "admin.screens.accept_invitation.your_account_is_ready": "Su cuenta está lista",
  "admin.screens.accept_invitation.your_account_is_made_sign":
    "Se creó su cuenta. Inicie sesión con su dirección de correo electrónico y la contraseña que acaba de elegir. Luego configurará el inicio de sesión en dos pasos.",
  "admin.screens.accept_invitation.sign_in": "Iniciar sesión",
  "admin.screens.accept_invitation.you_ve_joined": "Ya se unió",
  "admin.screens.accept_invitation.you_ve_joined_the_organization":
    "Ya se unió a la organización que lo invitó.",
  "admin.screens.accept_invitation.go_to_oculus": "Ir a Oculus",
  "admin.screens.accept_invitation.you_already_have_an_account": "Ya tiene una cuenta",
  "admin.screens.accept_invitation.joining": "Uniéndose…",
  "admin.screens.accept_invitation.join_with_my_account": "Unirme con mi cuenta",
  "admin.screens.accept_invitation.join_oculus": "Unirse a Oculus",
  "admin.screens.accept_invitation.email": "Correo electrónico",
  "admin.screens.accept_invitation.the_address_the_invitation_was":
    "La dirección a la que se envió la invitación.",
  "admin.screens.accept_invitation.your_name": "Su nombre",
  "admin.screens.accept_invitation.as_your_colleagues_will_see": "Como lo verán sus colegas.",
  "admin.screens.accept_invitation.password": "Contraseña",
  "admin.screens.accept_invitation.at_least_8_characters_15":
    "Al menos 8 caracteres; 15 o más es mejor. Una frase corta es fácil de recordar y difícil de adivinar.",
  "admin.screens.accept_invitation.type_it_again": "Escríbala de nuevo",
  "admin.screens.accept_invitation.making_your_account": "Creando su cuenta…",
  "admin.screens.accept_invitation.make_my_account": "Crear mi cuenta",
  "admin.screens.accept_invitation.i_already_have_an_oculus": "Ya tengo una cuenta de Oculus",
  "admin.screens.accept_invitation.this_invitation_link_can_t_be":
    "No se puede usar este enlace de invitación. Pida uno nuevo.",
  "admin.screens.accept_invitation.this_invitation_can_t_be_used":
    "Esta invitación no se puede usar con esa dirección de correo electrónico. Compruebe que escribió la dirección a la que se envió la invitación. Si es correcta, el enlace ya se usó o venció: pida uno nuevo.",
  "admin.screens.accept_invitation.if_it_happens_again_your_account":
    "Si vuelve a ocurrir, es posible que su cuenta ya esté creada: intente iniciar sesión con la contraseña que eligió.",
  "admin.screens.accept_invitation.sign_in_to_your_oculus_account":
    "Primero inicie sesión en su cuenta de Oculus en este navegador y luego abra de nuevo el enlace de invitación desde su correo.",
  "admin.screens.accept_invitation.type_your_email_address_your_name":
    "Escriba su dirección de correo electrónico, su nombre y una contraseña.",
  "admin.screens.accept_invitation.the_two_passwords_aren_t_the":
    "Las dos contraseñas no son iguales. Escríbalas de nuevo.",
  "admin.screens.accept_invitation.you_re_already_in_this_organization":
    "Ya pertenece a esta organización. Inicie sesión como de costumbre.",
  "admin.screens.accept_invitation.dead_invitation_if_you_are_signed":
    "{DEAD_INVITATION} Si ya inició sesión, compruebe que sea la cuenta a la que se envió la invitación.",
  "admin.screens.accept_invitation.invitation_links_work_once_until_they":
    "Los enlaces de invitación funcionan una sola vez, hasta que vencen, y solo para la dirección a la que se enviaron.",
  "admin.screens.accept_invitation.sign_in_to_finish_setting_it":
    "Inicie sesión para terminar de configurarla.",
  "admin.screens.accept_invitation.your_account_now_works_in_one":
    "Su cuenta ahora funciona en una organización más.",
  "admin.screens.accept_invitation.you_ve_joined_organization_name":
    "Se unió a {organizationName}.",
  "admin.screens.accept_invitation.what_choose_it_from_the_organization":
    "{what} Elíjala en el menú de organizaciones, o la próxima vez que inicie sesión.",
  "admin.screens.accept_invitation.this_invitation_can_be_added_to":
    "Esta invitación se puede agregar a la cuenta de Oculus que ya tiene.",
  "admin.screens.accept_invitation.you_already_have_an_oculus_account":
    "Ya tiene una cuenta de Oculus con esa dirección de correo electrónico. Si inició sesión en ella en este navegador, únase con ella ahora. Si no:",
  "admin.screens.accept_invitation.you_ve_been_invited_to_catalog":
    "Lo invitaron a catalogar, organizar y publicar la colección. Cree su cuenta: luego configurará el inicio de sesión en dos pasos.",
  "admin.screens.move_to_authenticator.change_the_sign_in_rules":
    "Cambiar las reglas de inicio de sesión",
  "admin.screens.move_to_authenticator.sign_out": "Cerrar sesión",
  "admin.screens.move_to_authenticator.save_your_new_recovery_codes":
    "Guarde sus nuevos códigos de recuperación",
  "admin.screens.move_to_authenticator.write_these_down_or_print":
    "Anótelos o imprímalos y guárdelos en un lugar seguro, lejos de su contraseña. Oculus no puede volver a mostrarlos.",
  "admin.screens.move_to_authenticator.recovery_codes": "Códigos de recuperación",
  "admin.screens.move_to_authenticator.continue_to_oculus": "Continuar a Oculus",
  "admin.screens.move_to_authenticator.scan_the_code_with_your":
    "Escanee el código con su aplicación",
  "admin.screens.move_to_authenticator.qr_code_to_add_oculus":
    "Código QR para agregar Oculus a su aplicación de autenticación",
  "admin.screens.move_to_authenticator.can_t_scan_it_type":
    "¿No puede escanearlo? Escriba esta clave en la aplicación:",
  "admin.screens.move_to_authenticator.code_from_your_email_or":
    "Código de su correo, o un código de recuperación",
  "admin.screens.move_to_authenticator.6_digit_code_from_the":
    "Código de 6 dígitos de la aplicación",
  "admin.screens.move_to_authenticator.checking": "Comprobando…",
  "admin.screens.move_to_authenticator.confirm": "Confirmar",
  "admin.screens.move_to_authenticator.send_a_new_code": "Enviar un código nuevo",
  "admin.screens.move_to_authenticator.set_up_an_authenticator_app":
    "Configurar una aplicación de autenticación",
  "admin.screens.move_to_authenticator.use_an_authenticator_app":
    "Usar una aplicación de autenticación",
  "admin.screens.move_to_authenticator.starting": "Iniciando…",
  "admin.screens.move_to_authenticator.start_setting_up": "Empezar la configuración",
  "admin.screens.move_to_authenticator.two_step_sign_in": "Inicio de sesión en dos pasos",
  "admin.screens.move_to_authenticator.there_is_nothing_to_change":
    "Aquí no hay nada que cambiar: su inicio de sesión en dos pasos ya usa una aplicación de autenticación, o su organización solo usa códigos enviados por correo. Para cambiarlo, pida a un administrador del sistema que lo restablezca.",
  "admin.screens.move_to_authenticator.your_organization_now_asks_everyone_to":
    "Su organización ahora pide que todos inicien sesión con un código de una aplicación de autenticación en el teléfono en lugar de un código enviado por correo. Configúrela ahora para continuar; toma un minuto. Hasta que termine, sus códigos por correo siguen funcionando.",
  "admin.screens.move_to_authenticator.an_authenticator_app_on_your_phone":
    "Una aplicación de autenticación en su teléfono es más segura que los códigos por correo: quien entre en su correo no puede usarla para iniciar sesión como usted. Una vez configurada la aplicación, los códigos por correo dejan de funcionar en su cuenta, y no puede volver a ellos sin que un administrador del sistema la restablezca.",
  "admin.screens.move_to_authenticator.that_set_up_has_ended_start":
    "Esa configuración terminó. Empiece de nuevo para obtener un código QR nuevo.",
  "admin.screens.move_to_authenticator.your_organization_doesn_t_use_authenticator":
    "Su organización no usa aplicaciones de autenticación para el inicio de sesión en dos pasos.",
  "admin.screens.move_to_authenticator.too_many_wrong_codes_sign_in":
    "Demasiados códigos incorrectos. Inicie sesión de nuevo.",
  "admin.screens.move_to_authenticator.your_session_has_ended_sign_in":
    "Su sesión terminó. Inicie sesión de nuevo.",
  "admin.screens.move_to_authenticator.we_sent_a_code_to_sent":
    "Enviamos un código a {sentTo}. Funciona durante 10 minutos. Nadie de su organización se lo pedirá jamás.",
  "admin.screens.move_to_authenticator.oculus_can_t_send_email_here":
    "Oculus no puede enviar correo aquí: escriba uno de sus códigos de recuperación.",
  "admin.screens.move_to_authenticator.type_the_code_from_your_email":
    "Escriba el código de su correo o uno de sus códigos de recuperación.",
  "admin.screens.move_to_authenticator.type_the_6_digit_code_your":
    "Escriba el código de 6 dígitos que su aplicación muestra ahora.",
  "admin.screens.move_to_authenticator.you_are_still_signed_in_problem":
    "Su sesión sigue iniciada: {problem}",
  "admin.screens.move_to_authenticator.you_are_signed_out": "Cerró sesión.",
  "admin.screens.move_to_authenticator.your_authenticator_app_is_set_up":
    "Su aplicación de autenticación está configurada, y los códigos por correo ya no funcionan en su cuenta. Sus códigos de recuperación anteriores también dejaron de funcionar: si pierde el teléfono, cada uno de estos códigos le permite iniciar sesión una vez. Solo se muestran ahora.",
  "admin.screens.move_to_authenticator.i_have_saved_these_codes_somewhere":
    "Guardé estos códigos en un lugar seguro",
  "admin.screens.move_to_authenticator.open_an_authenticator_app_on_your":
    "Abra una aplicación de autenticación en su teléfono (por ejemplo, Google Authenticator, Microsoft Authenticator o 2FAS), agregue una cuenta y escanee este código. Luego escriba el código que le enviamos por correo y el código de 6 dígitos que muestra la aplicación.",
  "admin.screens.move_to_authenticator.to_set_up_an_authenticator_app":
    "Para configurar una aplicación de autenticación",
  "admin.screens.set_up_from_account.save_your_recovery_codes":
    "Guarde sus códigos de recuperación",
  "admin.screens.set_up_from_account.write_these_down_or_print":
    "Anótelos o imprímalos y guárdelos en un lugar seguro, lejos de su contraseña. Oculus no puede volver a mostrarlos.",
  "admin.screens.set_up_from_account.recovery_codes": "Códigos de recuperación",
  "admin.screens.set_up_from_account.continue_to_oculus": "Continuar a Oculus",
  "admin.screens.set_up_from_account.scan_the_code_with_your":
    "Escanee el código con su aplicación",
  "admin.screens.set_up_from_account.check_your_email": "Revise su correo",
  "admin.screens.set_up_from_account.qr_code_to_add_oculus":
    "Código QR para agregar Oculus a su aplicación de autenticación",
  "admin.screens.set_up_from_account.can_t_scan_it_type":
    "¿No puede escanearlo? Escriba esta clave en la aplicación:",
  "admin.screens.set_up_from_account.6_digit_code_from_the": "Código de 6 dígitos de la aplicación",
  "admin.screens.set_up_from_account.6_digit_code_from_your": "Código de 6 dígitos de su correo",
  "admin.screens.set_up_from_account.checking": "Comprobando…",
  "admin.screens.set_up_from_account.confirm": "Confirmar",
  "admin.screens.set_up_from_account.send_a_new_code": "Enviar un código nuevo",
  "admin.screens.set_up_from_account.set_up_two_step_sign":
    "Configurar el inicio de sesión en dos pasos",
  "admin.screens.set_up_from_account.how_would_you_like_to": "¿Cómo quiere obtener sus códigos?",
  "admin.screens.set_up_from_account.an_authenticator_app_on_my":
    "Una aplicación de autenticación en mi teléfono (más segura)",
  "admin.screens.set_up_from_account.a_code_emailed_to_me": "Un código enviado por correo cada vez",
  "admin.screens.set_up_from_account.starting": "Iniciando…",
  "admin.screens.set_up_from_account.start_setting_up": "Empezar la configuración",
  "admin.screens.set_up_from_account.your_organization_lets_you_sign_in":
    "Su organización le permite iniciar sesión solo con su contraseña. Un segundo paso mantiene su cuenta segura aunque alguien conozca su contraseña: una vez configurado, inicia sesión con su contraseña y un código.",
  "admin.screens.set_up_from_account.that_set_up_has_ended_start":
    "Esa configuración terminó. Empiece de nuevo.",
  "admin.screens.set_up_from_account.your_organization_doesn_t_allow_that":
    "Su organización no permite esa forma de iniciar sesión en este momento.",
  "admin.screens.set_up_from_account.too_many_wrong_codes_sign_in":
    "Demasiados códigos incorrectos. Inicie sesión de nuevo.",
  "admin.screens.set_up_from_account.your_session_has_ended_sign_in":
    "Su sesión terminó. Inicie sesión de nuevo.",
  "admin.screens.set_up_from_account.type_the_6_digit_code_from":
    "Escriba el código de 6 dígitos de su correo.",
  "admin.screens.set_up_from_account.type_the_6_digit_code_your":
    "Escriba el código de 6 dígitos que su aplicación muestra ahora.",
  "admin.screens.set_up_from_account.two_step_sign_in_is_set":
    "El inicio de sesión en dos pasos está configurado, y se cerró su sesión en todos los demás lugares. Si pierde el teléfono o no puede acceder a su correo, cada uno de estos códigos le permite iniciar sesión una vez. Solo se muestran ahora.",
  "admin.screens.set_up_from_account.i_have_saved_these_codes_somewhere":
    "Guardé estos códigos en un lugar seguro",
  "admin.screens.set_up_from_account.open_an_authenticator_app_on_your":
    "Abra una aplicación de autenticación en su teléfono (por ejemplo, Google Authenticator, Microsoft Authenticator o 2FAS), agregue una cuenta y escanee este código. Luego escriba el código de 6 dígitos que muestra la aplicación.",
  "admin.screens.set_up_from_account.we_sent_a_code_to_sent":
    "Enviamos un código a {sentTo}. Funciona durante 10 minutos. Nadie de su organización se lo pedirá jamás.",
  "admin.screens.set_up_from_account.to_set_up_two_step_sign":
    "Para configurar el inicio de sesión en dos pasos",
  "admin.screens.pending.sign_in_first_a_sign_in":
    "Primero inicie sesión. Un inicio de sesión espera su código durante 10 minutos.",
  "admin.screens.pending.oculus_couldn_t_be_reached_try":
    "No se pudo conectar con Oculus. Intente de nuevo.",
  "admin.sets.batch_panels.what_happened": "Qué pasó",
  "admin.sets.batch_panels.change_a_field_across_the": "Cambiar un campo en todo el conjunto",
  "admin.sets.batch_panels.each_record_is_saved_on":
    "Cada registro se guarda por separado, como si usted lo editara, con su propia versión; los registros que requieren aprobación se envían a revisión. No se guarda nada hasta que vea la vista previa.",
  "admin.sets.batch_panels.field": "Campo",
  "admin.sets.batch_panels.change": "Cambio",
  "admin.sets.batch_panels.find_exactly_as_written": "Buscar (el texto tal como está escrito)",
  "admin.sets.batch_panels.replace_with": "Reemplazar con",
  "admin.sets.batch_panels.any_case": "Buscar sin distinguir mayúsculas (ship, Ship, SHIP)",
  "admin.sets.batch_panels.whole_words_only": "Solo palabras completas (ship, no shipwreck)",
  "admin.sets.batch_panels.value": "Valor",
  "admin.sets.batch_panels.the_value_is_json_for":
    "El valor es JSON (para fechas, términos, enlaces y otros campos estructurados)",
  "admin.sets.batch_panels.why_for_the_change_log":
    "Motivo (para el registro de cambios; opcional)",
  "admin.sets.batch_panels.preview_the_change": "Ver el cambio antes de guardar",
  "admin.sets.batch_panels.save": "Guardar",
  "admin.sets.batch_panels.record": "Registro",
  "admin.sets.batch_panels.before": "Antes",
  "admin.sets.batch_panels.after": "Después",
  "admin.sets.batch_panels.notes": "Notas",
  "admin.sets.batch_panels.no_change": "Sin cambios",
  "admin.sets.batch_panels.you_may_only_read_this": "Solo puede leer este registro. ",
  "admin.sets.batch_panels.previous_page": "Página anterior",
  "admin.sets.batch_panels.next_page": "Página siguiente",
  "admin.sets.batch_panels.putting_some_records_back_would":
    "Revertir algunos registros cambiaría lo que el público ve en este campo.",
  "admin.sets.batch_panels.undo_anyway_and_publish_the":
    "Deshacer de todos modos y publicar los valores anteriores",
  "admin.sets.batch_panels.publish_or_withdraw_the_set": "Publicar o retirar el conjunto",
  "admin.sets.batch_panels.each_record_goes_through_its":
    "Cada registro pasa por su propia publicación o retiro, con sus comprobaciones. Para deshacer, haga lo contrario con los mismos registros.",
  "admin.sets.batch_panels.what_to_do": "Qué hacer",
  "admin.sets.batch_panels.preview": "Vista previa",
  "admin.sets.batch_panels.now": "Ahora",
  "admin.sets.batch_panels.already_published": "Ya está publicado.",
  "admin.sets.batch_panels.not_published": "No está publicado.",
  "admin.sets.batch_panels.you_may_not_publish_or": "No puede publicar ni retirar este registro.",
  "admin.sets.batch_panels.not_now": "Ahora no",
  "admin.sets.batch_panels.set_it_to": "Asignarle",
  "admin.sets.batch_panels.add_a_value_to_it_a": "Agregarle un valor (una lista)",
  "admin.sets.batch_panels.replace_text_in_it": "Reemplazar texto en él",
  "admin.sets.batch_panels.clear_it": "Vaciarlo",
  "admin.sets.batch_panels.saved": "Guardado",
  "admin.sets.batch_panels.waiting_for_review": "En espera de revisión",
  "admin.sets.batch_panels.already_so": "Ya estaba así",
  "admin.sets.batch_panels.published": "Publicado",
  "admin.sets.batch_panels.withdrawn": "Retirado",
  "admin.sets.batch_panels.put_back": "Revertido",
  "admin.sets.batch_panels.not_saved": "No guardado",
  "admin.sets.batch_panels.choose_a_field": "Elija un campo.",
  "admin.sets.batch_panels.the_value_isn_t_json_untick":
    "El valor no es JSON. Desmarque JSON para enviarlo como texto.",
  "admin.sets.batch_panels.preview_rows_number_of_the_total":
    "Vista previa: {rows, number} de los {total, number} registros que puede ver, página {pages, number}",
  "admin.sets.batch_panels.save_title": "Guardar {title}",
  "admin.sets.batch_panels.save_the_n_ticked_records":
    "Guardar {ticked, plural, one {# registro marcado} other {# registros marcados}}",
  "admin.sets.batch_panels.undo_this_batch_n_records":
    "Deshacer este lote ({undo, plural, one {# registro} other {# registros}})",
  "admin.sets.batch_panels.publish": "Publicar",
  "admin.sets.batch_panels.withdraw": "Retirar",
  "admin.sets.batch_panels.publish_them_on_the_public_sites": "Publicarlos en los sitios públicos",
  "admin.sets.batch_panels.withdraw_them_from_the_public_sites":
    "Retirarlos de los sitios públicos",
  "admin.sets.batch_panels.rows_number_of_the_total_number":
    "{rows, number} de los {total, number} registros que usted puede ver, página {pages, number}",
  "admin.sets.batch_panels.this_puts_n_records_on_the":
    "Esto pone {ticked, plural, one {# registro} other {# registros}} en los sitios públicos.",
  "admin.sets.batch_panels.this_takes_n_records_off_the":
    "Esto retira {ticked, plural, one {# registro} other {# registros}} de los sitios públicos.",
  "admin.sets.batch_panels.yes_verb_them": "Sí, {verb}",
  "admin.sets.batch_panels.verb_the_n_ticked_records":
    "{verb} {ticked, plural, one {# registro marcado} other {# registros marcados}}",
  "admin.sets.sets.sets": "Conjuntos",
  "admin.sets.sets.your_sets_and_those_shared": "Sus conjuntos y los compartidos con usted",
  "admin.sets.sets.loading": "Cargando…",
  "admin.sets.sets.no_sets_yet_make_one":
    "Aún no hay conjuntos. Cree uno abajo, o busque en la lista de objetos y guarde los resultados como conjunto.",
  "admin.sets.sets.name": "Nombre",
  "admin.sets.sets.records": "Registros",
  "admin.sets.sets.who_sees_it": "Quién lo ve",
  "admin.sets.sets.last_changed": "Último cambio",
  "admin.sets.sets.yours_shared_with_this_site": "Suyo, compartido con el personal de este sitio",
  "admin.sets.sets.yours_only": "Solo suyo",
  "admin.sets.sets.shared_with_you": "Compartido con usted",
  "admin.sets.sets.make_a_set": "Crear un conjunto",
  "admin.sets.sets.make_the_set": "Crear el conjunto",
  "admin.sets.sets.set_not_found": "No se encontró el conjunto",
  "admin.sets.sets.back_to_sets": "Volver a los conjuntos",
  "admin.sets.sets.yours_only_2": "solo suyo",
  "admin.sets.sets.shared_with_you_2": "compartido con usted",
  "admin.sets.sets.to_change_it_open_it":
    "Para cambiarlo, ábralo desde el sitio donde los ve todos, o guarde una copia de lo que ve.",
  "admin.sets.sets.about_this_set": "Acerca de este conjunto",
  "admin.sets.sets.description": "Descripción",
  "admin.sets.sets.those_it_is_shared_with":
    "Las personas con quienes se comparte ven su nombre, descripción y búsqueda tal como están escritos, y cada una ve solo los registros que puede ver.",
  "admin.sets.sets.none_you_can_see_here": "Aún no hay ninguno que pueda ver aquí.",
  "admin.sets.sets.find_a_record_to_add": "Buscar un registro para agregar",
  "admin.sets.sets.save_the_set": "Guardar el conjunto",
  "admin.sets.sets.save_a_copy_for_yourself": "Guardar una copia para usted",
  "admin.sets.sets.yes_delete_the_set": "Sí, eliminar el conjunto",
  "admin.sets.sets.keep_it": "Conservarlo",
  "admin.sets.sets.delete_the_set": "Eliminar el conjunto",
  "admin.sets.sets.deleting_a_set_leaves_its":
    "Al eliminar un conjunto, sus registros quedan como están; solo desaparece la lista.",
  "admin.sets.sets.named_lists_of_site_name_s":
    "Listas con nombre de registros de {siteName}, elegidos a mano o guardados de una búsqueda, para trabajar con ellos juntos: editar un campo en todos, o publicarlos o retirarlos.",
  "admin.sets.sets.name_copy": "{name} (copia)",
  "admin.sets.sets.n_records": "{set, plural, one {# registro} other {# registros}}",
  "admin.sets.sets.yours_shared_with_site_name_s": "suyo, compartido con el personal de {siteName}",
  "admin.sets.sets.kept_from_the_search_query": "guardado de la búsqueda «{query}»",
  "admin.sets.sets.this_set_also_holds_n_records":
    "Este conjunto también contiene {hidden, plural, one {# registro} other {# registros}} que usted no puede ver aquí (en otro sitio, fuera de su alcance o eliminados).",
  "admin.sets.sets.share_with_site_name_s_staff": "Compartir con el personal de {siteName}",
  "admin.sets.sets.take_title_out": "Sacar {title}",
  "admin.sets.sets.add": "Agregar",
  "admin.sheets.boxes.day": "Día en que se ingresaron los registros",
  "admin.sheets.boxes.intro":
    "Las cajas y carpetas que ya están en ese lugar se usan; las demás se crean allí. Escriba una caja como su número (12), o su tipo y número (Caja grande 3).",
  "admin.sheets.boxes.made": "Cajas y carpetas que se crearían",
  "admin.sheets.boxes.needed": "Elija el lugar y vuelva a comprobar.",
  "admin.sheets.boxes.no_places":
    "Aún no hay sala ni estante donde poner cajas. Primero agregue uno en Depósito.",
  "admin.sheets.boxes.place": "Sala, estante u otro lugar donde están las cajas",
  "admin.sheets.boxes.title": "Cajas y carpetas",
  "admin.sheets.files.after_save":
    "Primero guarde las filas; después agregue estos archivos a sus registros.",
  "admin.sheets.files.choose": "Elegir los archivos",
  "admin.sheets.files.choose_folder": "Elegir su carpeta",
  "admin.sheets.files.found": "Se encontraron {found} de los {named} archivos nombrados.",
  "admin.sheets.files.intro":
    "{count, plural, one {La hoja de cálculo nombra # archivo.} other {La hoja de cálculo nombra # archivos.}} Elíjalos, o la carpeta donde están: cada uno va al registro de su fila.",
  "admin.sheets.files.missing": "Nombrados, pero no están entre los archivos que eligió",
  "admin.sheets.files.no_template":
    "Ninguna plantilla permite digitalizaciones ni grabaciones, así que no se pueden guardar archivos.",
  "admin.sheets.files.send":
    "{count, plural, one {Agregar # archivo a su registro} other {Agregar # archivos a sus registros}}",
  "admin.sheets.files.sending": "Agregando {name}…",
  "admin.sheets.files.sent":
    "{count, plural, one {Se agregó # archivo.} other {Se agregaron # archivos.}}{had, plural, =0 {} one { # ya estaba en su registro.} other { # ya estaban en sus registros.}}",
  "admin.sheets.files.title": "Archivos nombrados en la hoja de cálculo",
  "admin.sheets.files.twice":
    "Dos de los archivos que eligió tienen este nombre, así que no se usa ninguno",
  "admin.sheets.files.unused":
    "{count, plural, one {# archivo que eligió no se nombra en la hoja de cálculo y se omite.} other {# archivos que eligió no se nombran en la hoja de cálculo y se omiten.}}",
  "admin.sheets.kind_update": "Cada fila actualiza un",
  "admin.sheets.mode": "Qué hacen las filas",
  "admin.sheets.mode.create": "Crear borradores nuevos",
  "admin.sheets.mode.update": "Actualizar registros que ya están aquí",
  "admin.sheets.mode.update_help":
    "Cada fila cambia el registro que tiene su número de ID. Una celda vacía deja su campo sin cambios. Usted ve cada cambio antes de guardarlo, y puede deshacer la actualización después.",
  "admin.sheets.not_permitted": "Su rol en este sitio no permite hacer esto.",
  "admin.sheets.past.left": "No deshecho, o solo en parte",
  "admin.sheets.past.no": "Conservarla",
  "admin.sheets.past.one":
    "{day}, {name}: {records, plural, one {# registro} other {# registros}}{undone, plural, =0 {} one {, # deshecho} other {, # deshechos}}",
  "admin.sheets.past.public":
    "Al deshacer, los valores anteriores vuelven a campos que el público puede ver.",
  "admin.sheets.past.public_yes": "Restaurarlos",
  "admin.sheets.past.sure": "¿Dejar estos registros como estaban antes?",
  "admin.sheets.past.title": "Sus actualizaciones desde hojas de cálculo",
  "admin.sheets.past.undo": "Deshacer",
  "admin.sheets.past.undo_named": "Deshacer la actualización de {name}",
  "admin.sheets.past.yes": "Sí, deshacerla",
  "admin.sheets.saved.delete": "Eliminar «{name}»",
  "admin.sheets.saved.deleted": "Se eliminó «{name}».",
  "admin.sheets.saved.done": "Las columnas se guardaron como «{name}».",
  "admin.sheets.saved.help":
    "Para la próxima hoja de cálculo como esta. Todas las personas que agregan registros en este sitio pueden usarlas. Si usa el mismo nombre otra vez, se reemplazan.",
  "admin.sheets.saved.missing":
    "No se usaron, porque esta hoja de cálculo o plantilla no las tiene: {columns}.",
  "admin.sheets.saved.name": "Guardar estas columnas como",
  "admin.sheets.saved.none": "Ninguna",
  "admin.sheets.saved.save": "Guardar las columnas",
  "admin.sheets.saved.title": "Columnas guardadas",
  "admin.sheets.saved.use": "Usar columnas guardadas",
  "admin.sheets.stale": "Algo cambió: vuelva a comprobar antes de guardar.",
  "admin.sheets.target.box": "Caja",
  "admin.sheets.target.files": "Nombres de archivo (valores entre |)",
  "admin.sheets.target.folder": "Carpeta",
  "admin.sheets.target.number": "El número de ID del registro",
  "admin.sheets.troubled": "Filas para revisar",
  "admin.sheets.update.becomes": "pasa a ser",
  "admin.sheets.update.changes": "Cambios",
  "admin.sheets.update.empty": "(vacío)",
  "admin.sheets.update.more": "Mostrar más (quedan {left})",
  "admin.sheets.update.open": "Abrir el registro",
  "admin.sheets.update.refused": "Filas que no se pueden usar",
  "admin.sheets.update.save":
    "{count, plural, one {Guardar los cambios en # registro} other {Guardar los cambios en # registros}}",
  "admin.sheets.update.saved":
    "{saved, plural, one {Se actualizó # registro.} other {Se actualizaron # registros.}}{proposed, plural, =0 {} one { # cambio espera revisión.} other { # cambios esperan revisión.}}{refused, plural, =0 {} one { # fue rechazado.} other { # fueron rechazados.}}",
  "admin.sheets.update.saving": "Guardando: {done} de {total}",
  "admin.sheets.update.summary":
    "{total, plural, one {# fila} other {# filas}}: {update} cambiarían un registro, {same} no cambiarían nada, {refused} no se pueden usar.",
  "admin.sheets.update.troubled": "Registros para revisar",
  "admin.sheets.sheet_files.files_added_from_a_spreadsheet":
    "Archivos agregados desde una hoja de cálculo",
  "admin.settings.api_keys.api_keys": "Claves de API",
  "admin.settings.api_keys.loading_keys": "Cargando claves…",
  "admin.settings.api_keys.no_keys_yet": "Aún no hay claves.",
  "admin.settings.api_keys.api_keys_newest_first": "Claves de API, las más nuevas primero",
  "admin.settings.api_keys.for": "Para",
  "admin.settings.api_keys.ends_in": "Termina en",
  "admin.settings.api_keys.limits": "Límites",
  "admin.settings.api_keys.made": "Creada",
  "admin.settings.api_keys.state": "Estado",
  "admin.settings.api_keys.make_a_key": "Crear una clave",
  "admin.settings.api_keys.who_it_is_for": "Para quién es",
  "admin.settings.api_keys.its_limits": "Sus límites",
  "admin.settings.api_keys.making": "Creando…",
  "admin.settings.api_keys.make_the_key": "Crear la clave",
  "admin.settings.api_keys.to_make_or_revoke_api_keys": "Para crear o revocar claves de API",
  "admin.settings.api_keys.x_oculus_api_key": "X-Oculus-Api-Key",
  "admin.settings.api_keys.a_key_lets_another_project_read":
    "Una clave permite que otro proyecto lea sus sitios públicos con sus propios límites en lugar de los de su dirección. No lee nada que un visitante no pueda. Envíela como el encabezado{name}. En alojamiento compartido en modo de una sola solicitud, las claves se ignoran.",
  "admin.settings.api_keys.the_keys_couldn_t_be_loaded":
    "No se pudieron cargar las claves. {problem}",
  "admin.settings.api_keys.n_times_an_address":
    "{rateScale, plural, one {Como una dirección} other {# veces una dirección}}",
  "admin.settings.api_keys.revoke_the_key_for_name": "Revocar la clave de {name}",
  "admin.settings.api_keys.revoked_revoked_at": "Revocada {revokedAt}",
  "admin.settings.api_keys.n_times_one_address":
    "{n, plural, one {Como una dirección} other {# veces una dirección}}",
  "admin.settings.api_keys.the_new_key_shown_this_once":
    "La clave nueva, que se muestra solo esta vez: {name}. Cópiela ahora y désela solo al proyecto para el que es.",
  "admin.settings.backups.backups": "Copias de seguridad",
  "admin.settings.backups.only_system_managers_can_set":
    "Solo los administradores del sistema pueden configurar las copias de seguridad.",
  "admin.settings.backups.loading": "Cargando…",
  "admin.settings.backups.a_backup_is_a_copy":
    "Una copia de seguridad es una copia de toda la base de datos en un solo archivo (o, en una copia completa, la base de datos y todos los archivos guardados), creada en este servidor por la tarea en segundo plano y guardada en una carpeta privada fuera del sitio web público. Guarde también copias en otro lugar que no sea este servidor.",
  "admin.settings.backups.schedule": "Programación",
  "admin.settings.backups.how_often": "Con qué frecuencia",
  "admin.settings.backups.every_day": "Todos los días",
  "admin.settings.backups.every_week": "Todas las semanas",
  "admin.settings.backups.on": "El",
  "admin.settings.backups.time_zone": "Zona horaria",
  "admin.settings.backups.what_to_back_up": "Qué copiar",
  "admin.settings.backups.the_database_records_people_settings":
    "La base de datos (registros, personas, configuración)",
  "admin.settings.backups.everything_the_database_and_every":
    "Todo: la base de datos y todos los archivos guardados",
  "admin.settings.backups.a_full_backup_also_holds":
    "Una copia completa también contiene cada original, digitalización de escritura, miniatura e imagen de zoom, así que puede ocupar muchos gigabytes. Se rechaza cuando el disco se quedaría sin espacio.",
  "admin.settings.backups.work_out_its_size_now": "Calcular su tamaño ahora",
  "admin.settings.backups.backups_to_keep_the_oldest":
    "Copias que se conservan (las más antiguas se eliminan)",
  "admin.settings.backups.backups_are_off": "Las copias de seguridad están desactivadas.",
  "admin.settings.backups.save_the_schedule": "Guardar la programación",
  "admin.settings.backups.back_up_now": "Hacer una copia ahora",
  "admin.settings.backups.a_backup_asked_for_is":
    "Hay una copia solicitada en espera de la tarea en segundo plano.",
  "admin.settings.backups.latest_backups": "Últimas copias de seguridad",
  "admin.settings.backups.no_backups_yet": "Aún no hay copias de seguridad.",
  "admin.settings.backups.started": "Inicio",
  "admin.settings.backups.why": "Motivo",
  "admin.settings.backups.result": "Resultado",
  "admin.settings.backups.download": "Descargar",
  "admin.settings.backups.asked_for": "Solicitada",
  "admin.settings.backups.on_the_schedule": "Programada",
  "admin.settings.backups.stop": "Detener",
  "admin.settings.backups.this_page_fetches_the_parts":
    "Esta página obtiene las partes una tras otra, en este navegador (el enlace solo funciona aquí). Si el navegador lo permite, usted elige una carpeta una vez y todas las partes se guardan en ella; si no, cada parte se guarda como una descarga, y el navegador puede pedir una vez que permita varias descargas. Mantenga esta página abierta hasta que diga que todas están guardadas.",
  "admin.settings.backups.a_backup_holds_every_private":
    "Una copia de seguridad contiene todos los registros privados, datos de donantes y cuentas de personas. Guárdela en un lugar privado, fuera de este servidor.",
  "admin.settings.backups.sunday": "Domingo",
  "admin.settings.backups.monday": "Lunes",
  "admin.settings.backups.tuesday": "Martes",
  "admin.settings.backups.wednesday": "Miércoles",
  "admin.settings.backups.thursday": "Jueves",
  "admin.settings.backups.friday": "Viernes",
  "admin.settings.backups.saturday": "Sábado",
  "admin.settings.backups.this_backup_is_too_large_to":
    "Esta copia es demasiado grande para descargarla en partes tan pequeñas en este servidor. Pida a quien administra el servidor que aumente el memory_limit de PHP, o copie la copia directamente desde el servidor.",
  "admin.settings.backups.no_connection_for_backups_is_set":
    "No hay una conexión configurada para las copias de seguridad. Pida a quien administra el servidor que defina OCULUS_BACKUP_DATABASE_URL con la conexión del propietario de la base de datos (la que usan las actualizaciones).",
  "admin.settings.backups.this_server_has_no_postgre_sql":
    "Este servidor no tiene herramientas de copia de PostgreSQL (pg_dump) tan nuevas como la base de datos. Hasta que las tenga, conserve las copias de su proveedor de alojamiento (en SiteGround: Site Tools › Security › Backups).",
  "admin.settings.backups.this_server_s_postgre_sql_backup":
    "Las herramientas de copia de PostgreSQL de este servidor son más antiguas que la base de datos. Hasta que se encuentren unas más nuevas, conserve las copias de su proveedor de alojamiento (en SiteGround: Site Tools › Security › Backups).",
  "admin.settings.backups.the_database_server_is_too_old":
    "El servidor de base de datos es demasiado antiguo para hacer copias de seguridad.",
  "admin.settings.backups.the_database_backup_tool_stopped_with":
    "La herramienta de copia de la base de datos se detuvo con un error.",
  "admin.settings.backups.the_backup_couldn_t_be_written":
    "No se pudo escribir la copia en la carpeta de copias de seguridad (¿está lleno el disco?).",
  "admin.settings.backups.a_backup_with_the_same_name": "Ya existía una copia con el mismo nombre.",
  "admin.settings.backups.the_backup_was_stopped_before_it":
    "La copia se detuvo antes de terminar (el servidor se detuvo o se reinició).",
  "admin.settings.backups.the_backup_was_stopped_because_it":
    "La copia se detuvo porque perdió el contacto con la base de datos durante varios minutos, así que no podía iniciarse una segunda copia junto a ella.",
  "admin.settings.backups.the_backup_folder_must_be_a":
    "La carpeta de copias de seguridad debe ser una ruta completa (OCULUS_BACKUP_DIR).",
  "admin.settings.backups.the_backup_folder_is_inside_a":
    "La carpeta de copias de seguridad está dentro de una carpeta que el servidor web publica. Elija una fuera de public_html.",
  "admin.settings.backups.the_backup_folder_is_inside_the":
    "La carpeta de copias de seguridad está dentro de la carpeta de los archivos guardados. Elija otra.",
  "admin.settings.backups.the_backup_folder_is_inside_oculus":
    "La carpeta de copias de seguridad está dentro de la carpeta de Oculus. Elija otra.",
  "admin.settings.backups.the_backup_folder_is_a_link":
    "La carpeta de copias de seguridad es un enlace a otra carpeta. Indique la carpeta misma.",
  "admin.settings.backups.something_other_than_a_folder_is":
    "Donde debería estar la carpeta de copias de seguridad hay algo que no es una carpeta.",
  "admin.settings.backups.the_backup_folder_belongs_to_another":
    "La carpeta de copias de seguridad pertenece a otra cuenta del servidor.",
  "admin.settings.backups.others_on_the_server_can_read":
    "Otros en el servidor pueden leer o cambiar la carpeta de copias de seguridad. Hágala privada (chmod 700).",
  "admin.settings.backups.another_oculus_install_on_this_account":
    "Otra instalación de Oculus en esta cuenta ya usa esta carpeta de copias de seguridad, y dos instalaciones que la compartieran se eliminarían las copias entre sí. Dé a cada instalación su propia carpeta con OCULUS_BACKUP_DIR (una copia de pruebas necesita la suya).",
  "admin.settings.backups.the_backup_folder_can_t_be":
    "No se puede crear ni leer la carpeta de copias de seguridad.",
  "admin.settings.backups.there_wasn_t_enough_free_space":
    "No había suficiente espacio libre en el disco para la copia.",
  "admin.settings.backups.the_backup_failed": "La copia de seguridad falló.",
  "admin.settings.backups.stopped": "Detenida.",
  "admin.settings.backups.the_download_link_has_run_out":
    "El enlace de descarga venció. Cree uno nuevo para continuar.",
  "admin.settings.backups.this_part_has_been_started_three":
    "Esta parte ya se ha iniciado tres veces. Cree un enlace nuevo para continuar.",
  "admin.settings.backups.this_backup_has_been_deleted": "Esta copia de seguridad se eliminó.",
  "admin.settings.backups.the_download_link_no_longer_works":
    "El enlace de descarga ya no funciona en este navegador. Cree uno nuevo para continuar.",
  "admin.settings.backups.the_backup_changed_on_the_server":
    "La copia cambió en el servidor. Cree un enlace nuevo.",
  "admin.settings.backups.this_part_is_already_being_downloaded":
    "Esta parte ya se está descargando en otra pestaña.",
  "admin.settings.backups.value_kb": "{value} KB",
  "admin.settings.backups.to_fixed_mb": "{toFixed} MB",
  "admin.settings.backups.to_fixed_gb": "{toFixed} GB",
  "admin.settings.backups.running": "En curso…",
  "admin.settings.backups.made_bytes": "Creada, {bytes}",
  "admin.settings.backups.made_deleted_as_an_older_one": "Creada; eliminada por ser más antigua",
  "admin.settings.backups.stopped_why": "Detenida. {why}",
  "admin.settings.backups.failed_why": "Falló. {why}",
  "admin.settings.backups.to_change_backups": "Para cambiar las copias de seguridad",
  "admin.settings.backups.someone_else_changed_the_schedule_meanwhile":
    "Otra persona cambió la programación mientras tanto. La página muestra ahora la suya; haga su cambio de nuevo.",
  "admin.settings.backups.saved_backups_run_on_this_schedule":
    "Guardado. Las copias de seguridad se hacen según esta programación.",
  "admin.settings.backups.saved_backups_are_off":
    "Guardado. Las copias de seguridad están desactivadas.",
  "admin.settings.backups.asked_for_the_background_job_makes":
    "Solicitada. La tarea en segundo plano crea la copia en unos minutos; aparece abajo.",
  "admin.settings.backups.all_parts_number_parts_are_saved":
    "Se guardaron las {parts, number} partes.",
  "admin.settings.backups.a_part_couldn_t_be_downloaded": "No se pudo descargar una parte.",
  "admin.settings.backups.code_parts_before_part_part_are":
    "{code} Las partes anteriores a la parte {part} están guardadas; para continuar, elija «Continuar desde la parte {part}».",
  "admin.settings.backups.download_link_made_start_it_within":
    "Se creó el enlace de descarga. Inicie la descarga en un plazo de 15 minutos; después funciona durante 6 horas, solo en este navegador. Una parte que se interrumpe a la mitad se puede descargar de nuevo (cada parte hasta tres veces).",
  "admin.settings.backups.make_backups_on_a_schedule":
    "Hacer copias de seguridad según una programación",
  "admin.settings.backups.at_time_zone": "A las ({timeZone})",
  "admin.settings.backups.not_enough_so_it_would_be": "no es suficiente, así que se rechazaría.",
  "admin.settings.backups.the_backup_folder_s_disk_has":
    "El disco de la carpeta de copias de seguridad tiene {freeBytes} libres{what}",
  "admin.settings.backups.a_full_backup_now_would_be":
    "Una copia completa ahora ocuparía {partial, plural, one {al menos} other {alrededor de}} {bytes} ({files, plural, one {# archivo guardado} other {# archivos guardados}}).{what}",
  "admin.settings.backups.the_next_backup_is_due_next":
    "La próxima copia está prevista para {next}.",
  "admin.settings.backups.what_backups_go_to_dir": "{what} Las copias de seguridad van a {dir}.",
  "admin.settings.backups.in_bytes_number_parts": "en {bytes, number} partes",
  "admin.settings.backups.this_backup_is_in_n_parts":
    "{count, plural, one {Descargue la copia:} other {Esta copia está en # partes. Guárdelas todas juntas en una carpeta; npm run restore las vuelve a unir}} (comience antes de {expiresAt}; después el enlace funciona durante 6 horas)",
  "admin.settings.backups.download_all_parts_number_parts": "Descargar las {parts, number} partes",
  "admin.settings.backups.carry_on_from_part_resume": "Continuar desde la parte {resume}",
  "admin.settings.backups.downloading_done_of_parts_number_parts":
    "Descargando: {done} de {parts, number} partes guardadas.",
  "admin.settings.backups.or_one_part_at_a_time":
    "{count, plural, one {La descarga} other {O una parte a la vez (# enlaces)}}",
  "admin.settings.claude_settings.loading": "Cargando…",
  "admin.settings.claude_settings.claude": "Claude",
  "admin.settings.claude_settings.claude_anthropic_s_ai_can":
    "Claude, la IA de Anthropic, puede ayudar al personal a catalogar registros, adjuntar archivos, publicar, configurar sitios y crear los sitios públicos, y examinar los problemas que Oculus encuentre en sí mismo. Solo hace lo que la persona que pregunta puede hacer, y solo lo que usted le permita abajo para esa persona. Los cambios esperan a que la persona presione Confirmar.",
  "admin.settings.claude_settings.when_claude_is_on_what":
    "Cuando Claude está activado, lo que lee para ayudar a alguien (registros, campos solo para el personal y, si usted lo permite, datos de donantes) se envía al servicio de Anthropic por una conexión cifrada. No marque «Donantes, ingresos y escrituras» para quienes su Claude no deba ver a los donantes.",
  "admin.settings.claude_settings.claude_is_on_for_this":
    "Claude está activado para esta organización",
  "admin.settings.claude_settings.model": "Modelo",
  "admin.settings.claude_settings.ask_the_person_first": "Preguntar primero a la persona",
  "admin.settings.claude_settings.publishing_withdrawing_deleting_removing_files":
    "Publicar, retirar, eliminar, quitar archivos, subir archivos, la configuración del sitio y las páginas públicas siempre preguntan primero.",
  "admin.settings.claude_settings.anthropic_api_key": "Clave de API de Anthropic",
  "admin.settings.claude_settings.replace_the_api_key": "Reemplazar la clave de API",
  "admin.settings.claude_settings.from_console_anthropic_com_it":
    "De console.anthropic.com. Se guarda cifrada y no se vuelve a mostrar.",
  "admin.settings.claude_settings.remove_the_stored_key_turns":
    "Quitar la clave guardada (desactiva Claude)",
  "admin.settings.claude_settings.claude_connector": "Conector de Claude",
  "admin.settings.claude_settings.lets_staff_connect_claude_s":
    "Permite que el personal conecte las aplicaciones de Claude (claude.ai, las aplicaciones de escritorio y teléfono, Claude Code) a Oculus, cada persona iniciando sesión con su cuenta de Oculus («Sign in with Oculus»). No necesita clave de API: Claude funciona con el plan de Claude de cada persona. Los mismos niveles de abajo deciden lo que puede hacer, y cada persona elige solo lectura, cambios o todo al conectarse.",
  "admin.settings.claude_settings.staff_can_connect_claude_s":
    "El personal puede conectar las aplicaciones de Claude a Oculus",
  "admin.settings.claude_settings.saved": "Guardado.",
  "admin.settings.claude_settings.save_claude_settings": "Guardar la configuración de Claude",
  "admin.settings.claude_settings.connected_claude_apps": "Aplicaciones de Claude conectadas",
  "admin.settings.claude_settings.everyone_s_connections_disconnect_one":
    "Las conexiones de todos. Desconecte una y deja de funcionar de inmediato. Un cambio de contraseña, una cuenta desactivada o una membresía eliminada también terminan las conexiones de una persona.",
  "admin.settings.claude_settings.who_can_use_claude_and": "Quién puede usar Claude, y para qué",
  "admin.settings.claude_settings.nobody_can_use_claude_until":
    "Nadie puede usar Claude hasta que usted le asigne un nivel. «Todo el sistema» permite que Claude haga todo lo que esa persona puede hacer (para un administrador del sistema, también la Configuración del sistema). «Sitios elegidos» lo limita a esos sitios y a las capacidades que usted marque; siempre puede leer los registros allí.",
  "admin.settings.claude_settings.system_manager": " · administrador del sistema",
  "admin.settings.claude_settings.sites": "Sitios",
  "admin.settings.claude_settings.what_claude_may_do_there":
    "Lo que Claude puede hacer allí (además de leer)",
  "admin.settings.claude_settings.what_claude_has_done": "Lo que ha hecho Claude",
  "admin.settings.claude_settings.the_latest_50_actions_newest":
    "Las últimas 50 acciones, las más nuevas primero. Los registros y cambios también aparecen en el historial de cada registro.",
  "admin.settings.claude_settings.nothing_yet": "Nada todavía.",
  "admin.settings.claude_settings.when": "Cuándo",
  "admin.settings.claude_settings.for": "Para",
  "admin.settings.claude_settings.what": "Qué",
  "admin.settings.claude_settings.confirmed": "Confirmado",
  "admin.settings.claude_settings.result": "Resultado",
  "admin.settings.claude_settings.not_needed": "no fue necesario",
  "admin.settings.claude_settings.yes": "sí",
  "admin.settings.claude_settings.no": "no",
  "admin.settings.claude_settings.claude_opus_5_5_most_capable": "Claude Opus 5.5 (el más capaz)",
  "admin.settings.claude_settings.claude_sonnet_5_5_faster": "Claude Sonnet 5.5 (más rápido)",
  "admin.settings.claude_settings.claude_haiku_5_5_fastest": "Claude Haiku 5.5 (el más rápido)",
  "admin.settings.claude_settings.before_every_change_safest":
    "Antes de cada cambio (lo más seguro)",
  "admin.settings.claude_settings.only_before_risky_changes": "Solo antes de cambios riesgosos",
  "admin.settings.claude_settings.make_and_change_records": "Crear y cambiar registros",
  "admin.settings.claude_settings.upload_and_attach_files": "Subir y adjuntar archivos",
  "admin.settings.claude_settings.publish_and_withdraw": "Publicar y retirar",
  "admin.settings.claude_settings.delete_records": "Eliminar registros",
  "admin.settings.claude_settings.donors_accessions_and_deeds": "Donantes, ingresos y escrituras",
  "admin.settings.claude_settings.site_settings_design_and_public_pages":
    "Configuración del sitio, diseño y páginas públicas",
  "admin.settings.claude_settings.people_s_roles_on_the_site": "Roles de las personas en el sitio",
  "admin.settings.claude_settings.to_change_the_claude_settings":
    "Para cambiar la configuración de Claude",
  "admin.settings.claude_settings.add_an_api_key_before_turning":
    "Agregue una clave de API antes de activar Claude.",
  "admin.settings.claude_settings.a_key_ending_in_hint_is":
    "Hay guardada una clave que termina en {hint} (desde {toLocaleDateString}). Deje esto vacío para conservarla.",
  "admin.settings.claude_settings.in_claude_open_settings_connectors_add":
    "En Claude, abra Settings › Connectors › Add custom connector e ingrese {name}. Deje vacía la configuración avanzada. Lo que Claude lee para ayudar a alguien se envía a Anthropic con la cuenta de Claude de esa persona.",
  "admin.settings.claude_settings.to_change_display_name_s_claude":
    "Para cambiar el nivel de Claude de {displayName}",
  "admin.settings.claude_settings.claude_level_for_display_name":
    "Nivel de Claude de {displayName}",
  "admin.settings.claude_settings.no_claude": "Sin Claude",
  "admin.settings.claude_settings.chosen_sites": "Sitios elegidos",
  "admin.settings.claude_settings.whole_system": "Todo el sistema",
  "admin.settings.claude_settings.save_level_for_display_name": "Guardar el nivel de {displayName}",
  "admin.settings.claude_settings.cancelled_by_the_person": "cancelada por la persona",
  "admin.settings.claude_settings.refused_not_allowed": "rechazada: no permitido",
  "admin.settings.claude_settings.refused_no_such_tool": "rechazada: no existe esa herramienta",
  "admin.settings.claude_settings.upload_failed": "falló la subida",
  "admin.settings.custom_roles.besides_the_built_in_roles":
    "Además de los roles incorporados, una organización puede tener los suyos: un nombre y los permisos que da en un sitio. Los administradores del sitio los asignan como cualquier otro rol.",
  "admin.settings.custom_roles.loading": "Cargando…",
  "admin.settings.custom_roles.this_organization_has_no_roles":
    "Esta organización aún no tiene roles propios.",
  "admin.settings.custom_roles.role": "Rol",
  "admin.settings.custom_roles.permissions": "Permisos",
  "admin.settings.custom_roles.people": "Personas",
  "admin.settings.custom_roles.nobody": "Nadie",
  "admin.settings.custom_roles.back_to_the_custom_roles": "Volver a los roles personalizados",
  "admin.settings.custom_roles.this_gives_people_more_than":
    "Esto da a las personas más que antes:",
  "admin.settings.custom_roles.new_role": "Rol nuevo",
  "admin.settings.custom_roles.nobody_holds_it": "nadie lo tiene",
  "admin.settings.custom_roles.key": "Clave",
  "admin.settings.custom_roles.grants_and_the_change_log":
    "Las asignaciones y el registro de cambios nombran el rol con esto. No se puede cambiar después.",
  "admin.settings.custom_roles.name": "Nombre",
  "admin.settings.custom_roles.what_staff_see_such_as":
    "Lo que ve el personal, como Catalogador voluntario.",
  "admin.settings.custom_roles.description": "Descripción",
  "admin.settings.custom_roles.optional_who_the_role_is": "Opcional. Para quién es el rol.",
  "admin.settings.custom_roles.permissions_on_the_site_where":
    "Permisos en el sitio donde se asigna",
  "admin.settings.custom_roles.adding_editing_deleting_publishing_and":
    "Agregar, editar, eliminar, publicar y ver versiones anteriores también requieren «Ver registros», y editar datos de donantes requiere «Ver datos de donantes». Un rol que administra las personas del sitio solo puede dar roles que no administren a nadie y que no tengan nada que le falte a quien lo tiene, en sitios completos (S-067). Un rol no puede cambiar la configuración del sistema.",
  "admin.settings.custom_roles.saved": "Guardado.",
  "admin.settings.custom_roles.someone_else_changed_this_role":
    "Otra persona cambió este rol mientras usted lo editaba.",
  "admin.settings.custom_roles.show_the_latest_version": "Mostrar la versión más reciente",
  "admin.settings.custom_roles.make_the_role": "Crear el rol",
  "admin.settings.custom_roles.save": "Guardar",
  "admin.settings.custom_roles.save_this_role": "¿Guardar este rol?",
  "admin.settings.custom_roles.delete_this_role": "Eliminar este rol",
  "admin.settings.custom_roles.people_hold_this_role_choose":
    "Hay personas que tienen este rol. Elija el rol que recibirán en su lugar; cada asignación pasa en el mismo sitio, y el registro de cambios lo anota.",
  "admin.settings.custom_roles.move_its_holders_to": "Pasar a quienes lo tienen a",
  "admin.settings.custom_roles.choose_a_role": "Elija un rol",
  "admin.settings.custom_roles.nobody_holds_this_role": "Nadie tiene este rol.",
  "admin.settings.custom_roles.delete_the_role": "Eliminar el rol",
  "admin.settings.custom_roles.the_role_is_deleted_this":
    "El rol se elimina. Esto no se puede deshacer.",
  "admin.settings.custom_roles.custom_roles_of_organization_name":
    "Roles personalizados de {organizationName}",
  "admin.settings.custom_roles.new_custom_role": "Nuevo rol personalizado",
  "admin.settings.custom_roles.there_is_no_role_with_that":
    "No hay ningún rol con esa clave en {organizationName}. {link}",
  "admin.settings.custom_roles.n_grants_of_this_role_verb":
    "{grants, plural, one {# asignación} other {# asignaciones}} de este rol {verb}:",
  "admin.settings.custom_roles.to_save_this_role": "Para guardar este rol",
  "admin.settings.custom_roles.use_1_to_40_lower_case":
    "Use de 1 a 40 letras minúsculas y guiones bajos, comenzando con una letra.",
  "admin.settings.custom_roles.that_is_a_built_in_role": "Ese es el nombre de un rol incorporado.",
  "admin.settings.custom_roles.n_grants":
    "{grants, plural, one {# asignación} other {# asignaciones}}",
  "admin.settings.custom_roles.key_key_what": "Clave {key} · {what}",
  "admin.settings.custom_roles.asks_to_confirm": "(pide confirmación)",
  "admin.settings.custom_roles.your_changes_here_are_dropped": "(se descartan sus cambios aquí).",
  "admin.settings.custom_roles.save_it": "Guardarlo",
  "admin.settings.custom_roles.change_what_their_holders_may_do":
    "cambian lo que pueden hacer quienes las tienen",
  "admin.settings.custom_roles.to_delete_this_role": "Para eliminar este rol",
  "admin.settings.custom_roles.delete_role": "¿Eliminar «{role}»?",
  "admin.settings.custom_roles.delete_it": "Eliminarlo",
  "admin.settings.custom_roles.move_to_find": "pasar a {find}",
  "admin.settings.custom_roles.its_holders_move_to_find_then":
    "Quienes lo tienen pasan a {find} y después se elimina el rol. Esto no se puede deshacer.",
  "admin.settings.dublin_core_editor.back_to_the_templates": "Volver a las plantillas",
  "admin.settings.dublin_core_editor.loading": "Cargando…",
  "admin.settings.dublin_core_editor.dublin_core_mapping": "Correspondencia con Dublin Core",
  "admin.settings.dublin_core_editor.public_sites_share_each_published":
    "Los sitios públicos comparten los campos públicos de cada registro publicado como Dublin Core, para que otros catálogos y motores de búsqueda puedan leerlos. Elija qué campo sale como qué término. El título del registro siempre sale como Título. Los campos solo para el personal nunca se comparten.",
  "admin.settings.dublin_core_editor.this_template_has_no_dublin":
    "Esta plantilla aún no tiene una correspondencia con Dublin Core, así que ningún sitio público muestra sus registros, ni siquiera los publicados. Guarde una correspondencia para mostrarlos.",
  "admin.settings.dublin_core_editor.this_template_has_no_public":
    "A esta plantilla ya no le quedan campos públicos. Quite los campos asignados y guarde, o vuelva a hacer público un campo en la plantilla. Si sus registros necesitan sus derechos para publicarse, vuelva a hacer público el campo de derechos: una correspondencia sin él no se puede guardar.",
  "admin.settings.dublin_core_editor.this_template_has_no_public_2":
    "Esta plantilla aún no tiene campos públicos. Primero haga público un campo en la plantilla.",
  "admin.settings.dublin_core_editor.no_fields_are_mapped_yet": "Aún no hay campos asignados.",
  "admin.settings.dublin_core_editor.mapped_fields": "Campos asignados",
  "admin.settings.dublin_core_editor.remove": "Quitar",
  "admin.settings.dublin_core_editor.fill_in_from_the_fields":
    "Completar según las normas de los campos",
  "admin.settings.dublin_core_editor.save": "Guardar",
  "admin.settings.dublin_core_editor.the_server_checks_the_mapping":
    "El servidor comprueba la correspondencia con la plantilla antes de guardar. Si hay registros publicados que usan esta plantilla, el cambio aparece en los sitios públicos de inmediato, y primero se le pide que lo confirme.",
  "admin.settings.dublin_core_editor.someone_else_saved_this_mapping":
    "Otra persona guardó esta correspondencia mientras usted la editaba. Sus cambios no se guardaron.",
  "admin.settings.dublin_core_editor.load_the_latest_version": "Cargar la versión más reciente",
  "admin.settings.dublin_core_editor.the_mapping_wasn_t_saved":
    "No se guardó la correspondencia. Hay que corregir lo siguiente:",
  "admin.settings.dublin_core_editor.saved": "Guardado.",
  "admin.settings.dublin_core_editor.leave_without_saving": "¿Salir sin guardar?",
  "admin.settings.dublin_core_editor.you_have_changes_to_this":
    "Tiene cambios sin guardar en esta correspondencia.",
  "admin.settings.dublin_core_editor.confirm_this_change": "Confirme este cambio",
  "admin.settings.dublin_core_editor.that_is_too_many_to":
    "Son demasiados para enumerarlos uno por uno, así que revise la correspondencia misma antes de guardar. Si mientras tanto se publican o retiran registros, se le preguntará de nuevo con el número nuevo.",
  "admin.settings.dublin_core_editor.save_mapping": "Guardar la correspondencia",
  "admin.settings.dublin_core_editor.back_to_the_template": "Volver a la plantilla",
  "admin.settings.dublin_core_editor.title": "Título",
  "admin.settings.dublin_core_editor.alternative_title": "Título alternativo",
  "admin.settings.dublin_core_editor.creator": "Creador",
  "admin.settings.dublin_core_editor.contributor": "Colaborador",
  "admin.settings.dublin_core_editor.publisher": "Editor",
  "admin.settings.dublin_core_editor.date": "Fecha",
  "admin.settings.dublin_core_editor.date_created": "Fecha de creación",
  "admin.settings.dublin_core_editor.description": "Descripción",
  "admin.settings.dublin_core_editor.abstract": "Resumen",
  "admin.settings.dublin_core_editor.type": "Tipo",
  "admin.settings.dublin_core_editor.format": "Formato",
  "admin.settings.dublin_core_editor.extent": "Extensión",
  "admin.settings.dublin_core_editor.medium": "Soporte",
  "admin.settings.dublin_core_editor.identifier": "Identificador",
  "admin.settings.dublin_core_editor.bibliographic_citation": "Cita bibliográfica",
  "admin.settings.dublin_core_editor.source": "Fuente",
  "admin.settings.dublin_core_editor.language": "Idioma",
  "admin.settings.dublin_core_editor.relation": "Relación",
  "admin.settings.dublin_core_editor.is_part_of": "Es parte de",
  "admin.settings.dublin_core_editor.has_part": "Tiene como parte",
  "admin.settings.dublin_core_editor.is_format_of": "Es formato de",
  "admin.settings.dublin_core_editor.has_format": "Tiene formato",
  "admin.settings.dublin_core_editor.replaces": "Reemplaza a",
  "admin.settings.dublin_core_editor.is_replaced_by": "Es reemplazado por",
  "admin.settings.dublin_core_editor.coverage": "Cobertura",
  "admin.settings.dublin_core_editor.spatial_coverage_places": "Cobertura espacial (lugares)",
  "admin.settings.dublin_core_editor.temporal_coverage_periods": "Cobertura temporal (periodos)",
  "admin.settings.dublin_core_editor.subject": "Materia",
  "admin.settings.dublin_core_editor.rights": "Derechos",
  "admin.settings.dublin_core_editor.access_rights": "Derechos de acceso",
  "admin.settings.dublin_core_editor.license": "Licencia",
  "admin.settings.dublin_core_editor.rights_holder": "Titular de los derechos",
  "admin.settings.dublin_core_editor.provenance": "Procedencia",
  "admin.settings.dublin_core_editor.row_index_what_message": "Fila {index}{what}: {message}",
  "admin.settings.dublin_core_editor.there_is_no_template_with_that":
    "No hay ninguna plantilla con esa clave en {organizationName}. {link}",
  "admin.settings.dublin_core_editor.for_changes_to_what_the_public":
    "Para cambios en lo que muestran los sitios públicos",
  "admin.settings.dublin_core_editor.not_in_this_template": "no está en esta plantilla",
  "admin.settings.dublin_core_editor.staff_only_can_t_be_published":
    "solo para el personal, no se puede publicar",
  "admin.settings.dublin_core_editor.dublin_core_for_template_name":
    "Dublin Core de {templateName}",
  "admin.settings.dublin_core_editor.version_version": "Versión {version}",
  "admin.settings.dublin_core_editor.row_index_field": "Fila {index}: campo",
  "admin.settings.dublin_core_editor.row_index_goes_out_as": "Fila {index}: sale como",
  "admin.settings.dublin_core_editor.remove_row_index": "Quitar la fila {index}",
  "admin.settings.dublin_core_editor.map_a_field": "Asignar un campo",
  "admin.settings.dublin_core_editor.the_public_sites_show_it_now":
    "Los sitios públicos lo muestran ahora en {shownOn, plural, one {# registro publicado} other {# registros publicados}}.",
  "admin.settings.dublin_core_editor.leave_and_discard_my_changes": "Salir y descartar mis cambios",
  "admin.settings.dublin_core_editor.stay_on_this_mapping": "Quedarse en esta correspondencia",
  "admin.settings.dublin_core_editor.save_and_update_the_public_sites":
    "Guardar y actualizar los sitios públicos",
  "admin.settings.dublin_core_editor.this_change_shows_at_once_on":
    "Este cambio aparece de inmediato en {publishedRecords} {publishedRecords2, plural, one {registro publicado} other {registros publicados}} que usan esta plantilla.",
  "admin.settings.ead_settings.loading": "Cargando…",
  "admin.settings.ead_settings.finding_aids_ead": "Instrumentos de descripción (EAD)",
  "admin.settings.ead_settings.every_finding_aid_downloaded_as":
    "Cada instrumento de descripción descargado como EAD, por el personal o desde un sitio público, dice quién lo creó. Agregadores como TARO piden los dos códigos. Todas las casillas son opcionales: deje una vacía para omitirla de los archivos.",
  "admin.settings.ead_settings.agency_code": "Código de la institución",
  "admin.settings.ead_settings.your_organization_s_iso_15511":
    "El código ISO 15511 (ISIL) de su organización, como US-TxAuHRH: un prefijo de país u otro, un guion y hasta 11 letras, dígitos, dos puntos o guiones. En Estados Unidos es US- y el código de organización MARC de la Biblioteca del Congreso.",
  "admin.settings.ead_settings.country_code": "Código de país",
  "admin.settings.ead_settings.two_capital_letters_iso_3166":
    "Dos letras mayúsculas (ISO 3166-1), como US.",
  "admin.settings.ead_settings.organization_s_name_in_finding":
    "Nombre de la organización en los instrumentos de descripción",
  "admin.settings.ead_settings.the_name_of_the_organization":
    "El nombre de la organización que publica los instrumentos de descripción, como deben darlo los archivos. Hasta 200 caracteres.",
  "admin.settings.ead_settings.language_of_your_descriptions": "Idioma de sus descripciones",
  "admin.settings.ead_settings.the_language_the_finding_aids":
    "El idioma en que están escritos los instrumentos de descripción, no el idioma de los materiales.",
  "admin.settings.ead_settings.language": "Idioma",
  "admin.settings.ead_settings.in_words_such_as_english":
    "En palabras, como English. Es necesario si indica alguno de los códigos.",
  "admin.settings.ead_settings.language_code": "Código de idioma",
  "admin.settings.ead_settings.three_lowercase_letters_iso_639":
    "Tres letras minúsculas (ISO 639-2), como eng para inglés o spa para español.",
  "admin.settings.ead_settings.script_code": "Código de escritura",
  "admin.settings.ead_settings.four_letters_the_first_a":
    "Cuatro letras, la primera mayúscula (ISO 15924), como Latn para el alfabeto latino.",
  "admin.settings.ead_settings.someone_else_changed_these_settings":
    "Otra persona cambió esta configuración mientras usted la editaba.",
  "admin.settings.ead_settings.load_their_version": "Cargar su versión",
  "admin.settings.ead_settings.saved_finding_aids_downloaded_from":
    "Guardado. Los instrumentos de descripción que se descarguen a partir de ahora usan estos datos.",
  "admin.settings.ead_settings.save_finding_aid_settings":
    "Guardar la configuración de instrumentos de descripción",
  "admin.settings.ead_settings.to_change_the_finding_aid_settings":
    "Para cambiar la configuración de los instrumentos de descripción",
  "admin.settings.ead_settings.for_organization_name_only": "Solo para {organizationName}.",
  "admin.settings.ead_settings.last_changed_on_day": "Último cambio el {day}.",
  "admin.settings.file_cleanup.clean_up_removed_files": "Limpiar los archivos quitados",
  "admin.settings.file_cleanup.only_system_managers_can_clean":
    "Solo los administradores del sistema pueden limpiar los archivos quitados.",
  "admin.settings.file_cleanup.loading": "Cargando…",
  "admin.settings.file_cleanup.when_a_file_is_removed":
    "Cuando se quita un archivo de un registro, su copia permanece en el disco del servidor. La limpieza libera ese espacio en dos pasos, nunca para un archivo usado después de haberse quitado: un archivo quitado hace al menos 7 días va a la papelera, y un paso posterior, al menos un día después, lo elimina. Si se vuelve a subir el mismo archivo, se recupera de la papelera.",
  "admin.settings.file_cleanup.it_stopped_early_run_it":
    " Se detuvo antes de terminar; ejecútelo de nuevo para continuar.",
  "admin.settings.file_cleanup.removed_files_can_t_be":
    "No se pueden limpiar los archivos quitados.",
  "admin.settings.file_cleanup.what_is_waiting": "Lo que está en espera",
  "admin.settings.file_cleanup.ready_to_move_to_the": "Listos para pasar a la papelera",
  "admin.settings.file_cleanup.ready_to_delete_from_the": "Listos para eliminar de la papelera",
  "admin.settings.file_cleanup.in_the_trash_waiting_for": "En la papelera, esperando su día",
  "admin.settings.file_cleanup.stuck_in_the_trash_left":
    "Atascados en la papelera (no se tocan: pida que alguien revise el servidor)",
  "admin.settings.file_cleanup.to_put_back_from_the":
    "Para recuperar de la papelera (en uso otra vez)",
  "admin.settings.file_cleanup.run_a_clean_up_step": "Ejecutar un paso de limpieza",
  "admin.settings.file_cleanup.nothing_can_be_cleaned_up":
    "No hay nada que se pueda limpiar en este momento.",
  "admin.settings.file_cleanup.no_files_folder_is_set_up":
    "No hay una carpeta de archivos configurada en este servidor.",
  "admin.settings.file_cleanup.the_files_folder_hasn_t_been":
    "La carpeta de archivos aún no se ha preparado para esta base de datos. Reinicie Oculus.",
  "admin.settings.file_cleanup.the_files_folder_belongs_to_another":
    "La carpeta de archivos pertenece a otra instalación de Oculus, así que no se limpia nada.",
  "admin.settings.file_cleanup.another_database_is_using_the_files":
    "Otra base de datos está usando la carpeta de archivos, o esta base de datos se restauró o copió. No se limpia nada hasta que alguien en el servidor ejecute npm run files:adopt.",
  "admin.settings.file_cleanup.the_files_folder_names_another_database":
    "La carpeta de archivos nombra otra base de datos. Si este servidor de base de datos se actualizó (pg_upgrade) o se trasladó, alguien en el servidor debe detener todos los demás Oculus que usen la carpeta y ejecutar npm run files:adopt (espera tres horas sin actividad); los archivos quitados antes se conservan. Si es una copia de la base de datos que usa la carpeta, déjela como está.",
  "admin.settings.file_cleanup.oculus_can_t_read_this_database":
    "Oculus no puede leer la identidad de este servidor de base de datos, así que no se podría distinguir una copia restaurada en otro lugar, y no se limpia nada. Pida a quien administra la base de datos que permita que el rol de Oculus la lea (EXECUTE en pg_control_system()).",
  "admin.settings.file_cleanup.something_else_is_working_on_the":
    "Otra cosa está trabajando en la carpeta de archivos ahora mismo. Intente de nuevo en un minuto.",
  "admin.settings.file_cleanup.the_disk_the_files_folder_is":
    "El disco donde está la carpeta de archivos no guarda las fechas de los archivos con suficiente exactitud para saber si un archivo se volvió a usar, así que no se limpia nada en él.",
  "admin.settings.file_cleanup.value_kb": "{value} KB",
  "admin.settings.file_cleanup.to_fixed_mb": "{toFixed} MB",
  "admin.settings.file_cleanup.to_fixed_gb": "{toFixed} GB",
  "admin.settings.file_cleanup.n_files_bytes":
    "{n, plural, one {# archivo} other {# archivos}} ({bytes})",
  "admin.settings.file_cleanup.to_clean_up_removed_files": "Para limpiar los archivos quitados",
  "admin.settings.file_cleanup.done_moved_to_the_trash_trashed":
    "Listo. Pasados a la papelera: {trashed}. Eliminados: {deleted}. Recuperados: {restored}.{what}",
  "admin.settings.file_scans.loading": "Cargando…",
  "admin.settings.file_scans.virus_scanning": "Análisis antivirus",
  "admin.settings.file_scans.scanning_is_on_every_uploaded":
    "El análisis está activado. Cada archivo subido se analiza en busca de virus antes de que alguien pueda descargarlo o abrirlo.",
  "admin.settings.file_scans.after_the_scanner_s_virus":
    "Después de actualizar las firmas de virus del antivirus, analice todos los archivos de nuevo. Los archivos en cuarentena siguen en cuarentena.",
  "admin.settings.file_scans.scanning_was_turned_off_on":
    "El análisis se desactivó en el servidor. Vuelva a cargar esta página.",
  "admin.settings.file_scans.scan_every_file_again": "Analizar todos los archivos de nuevo",
  "admin.settings.file_scans.scan_every_file_again_2": "¿Analizar todos los archivos de nuevo?",
  "admin.settings.file_scans.every_file_of_this_organization":
    "Todos los archivos de esta organización se analizan de nuevo, unos pocos a la vez. Los archivos limpios se pueden seguir descargando y abriendo mientras esperan. Un archivo en el que ahora se encuentre un virus se pone en cuarentena, y después nadie puede abrirlo. Los archivos que no se pudieron analizar se intentan de nuevo ahora.",
  "admin.settings.file_scans.scanning_is_off_uploaded_files":
    "El análisis está desactivado: los archivos subidos no se analizan en busca de virus. Quien administra Oculus puede activarlo instalando ClamAV y definiendo OCULUS_CLAMD_SOCKET (u OCULUS_CLAMD_HOST).",
  "admin.settings.file_scans.quarantined_files": "Archivos en cuarentena",
  "admin.settings.file_scans.no_one_can_download_or":
    "Nadie puede descargar ni abrir estos archivos. Si el antivirus marcó alguno por error (un falso positivo), puede liberarlo: se analiza de nuevo, y solo se puede abrir si ese análisis lo encuentra limpio. Primero pida a quien administra el antivirus que actualice sus firmas, o encontrará lo mismo otra vez.",
  "admin.settings.file_scans.the_scanner_found_something_else":
    "El antivirus encontró algo más en este archivo después de que se cargó esta página. Revíselo de nuevo antes de liberarlo.",
  "admin.settings.file_scans.this_file_isn_t_quarantined": "Este archivo ya no está en cuarentena.",
  "admin.settings.file_scans.this_file_is_larger_than":
    "Este archivo es más grande de lo que admite el antivirus, así que no se pudo analizar de nuevo. Sigue en cuarentena.",
  "admin.settings.file_scans.scanning_was_turned_off_on_2":
    "El análisis se desactivó en el servidor, así que el archivo no se puede analizar de nuevo. Vuelva a cargar esta página.",
  "admin.settings.file_scans.no_file_is_quarantined": "No hay archivos en cuarentena.",
  "admin.settings.file_scans.a_stored_file": "Un archivo guardado",
  "admin.settings.file_scans.release_this_file_from_quarantine":
    "¿Liberar este archivo de la cuarentena?",
  "admin.settings.file_scans.why_is_this_a_false": "¿Por qué es un falso positivo?",
  "admin.settings.file_scans.for_example_the_scanner_s":
    "Por ejemplo: el proveedor del antivirus lo confirmó, o el archivo se comprobó de otra manera.",
  "admin.settings.file_scans.name_a_deed_scan": "{name} (digitalización de una escritura)",
  "admin.settings.file_scans.name_deed_scan_accession_accession_number":
    "{name} (digitalización de escritura, ingreso {accessionNumber})",
  "admin.settings.file_scans.to_scan_every_file_again": "Para analizar todos los archivos de nuevo",
  "admin.settings.file_scans.n_files_are_clean":
    "{clean, plural, one {# archivo está limpio} other {# archivos están limpios}}",
  "admin.settings.file_scans.n_clean_files_are_waiting_to":
    "{rescanning, plural, one {# archivo limpio espera un nuevo análisis (todavía se puede abrir)} other {# archivos limpios esperan un nuevo análisis (todavía se pueden abrir)}}",
  "admin.settings.file_scans.n_new_files_are_waiting_for":
    "{pending, plural, one {# archivo nuevo espera su análisis} other {# archivos nuevos esperan su análisis}}",
  "admin.settings.file_scans.n_files_from_before_scanning_was":
    "{unscanned, plural, one {# archivo anterior a la activación del análisis aún no se ha analizado (todavía se puede abrir)} other {# archivos anteriores a la activación del análisis aún no se han analizado (todavía se pueden abrir)}}",
  "admin.settings.file_scans.n_files_couldn_t_be_scanned":
    "{failed, plural, one {# archivo aún no se pudo analizar (se intentará más tarde)} other {# archivos aún no se pudieron analizar (se intentará más tarde)}}",
  "admin.settings.file_scans.n_files_are_too_large_to":
    "{tooLargeToScan, plural, one {# archivo es demasiado grande para analizarlo: todavía se puede abrir, pero no se ha analizado en busca de virus (se agregó antes de activar el análisis o antes de reducir el límite del antivirus)} other {# archivos son demasiado grandes para analizarlos: todavía se pueden abrir, pero no se han analizado en busca de virus (se agregaron antes de activar el análisis o antes de reducir el límite del antivirus)}}",
  "admin.settings.file_scans.n_new_files_were_too_large":
    "{failedTooLarge, plural, one {# archivo nuevo era demasiado grande para el antivirus y no se puede abrir (no se intentará de nuevo hasta que se aumente el límite del antivirus y se analicen todos los archivos otra vez)} other {# archivos nuevos eran demasiado grandes para el antivirus y no se pueden abrir (no se intentará de nuevo hasta que se aumente el límite del antivirus y se analicen todos los archivos otra vez)}}",
  "admin.settings.file_scans.n_files_hold_a_virus_and":
    "{infected, plural, one {# archivo contiene un virus y está en cuarentena} other {# archivos contienen un virus y están en cuarentena}}",
  "admin.settings.file_scans.n_files_will_be_scanned_again":
    "{queued, plural, one {# archivo se analizará de nuevo.} other {# archivos se analizarán de nuevo.}}",
  "admin.settings.file_scans.scan_them_again": "Analizarlos de nuevo",
  "admin.settings.file_scans.n_files_found_infected_earlier_stay":
    "{infected, plural, one {# archivo que antes se encontró infectado sigue} other {# archivos que antes se encontraron infectados siguen}} en cuarentena.",
  "admin.settings.file_scans.the_file": "El archivo",
  "admin.settings.file_scans.to_release_a_quarantined_file":
    "Para liberar un archivo en cuarentena",
  "admin.settings.file_scans.released_was_released_and_will_be":
    "{released} se liberó y se analizará de nuevo. Se podrá abrir cuando el análisis lo encuentre limpio.",
  "admin.settings.file_scans.and_n_other_files":
    "y {item, plural, one {# archivo más} other {# archivos más}}",
  "admin.settings.file_scans.the_scanner_found_signature_quarantined_at":
    "el antivirus encontró {signature}, {quarantinedAt}.",
  "admin.settings.file_scans.this_file": "este archivo",
  "admin.settings.file_scans.release_value": "Liberar {value}…",
  "admin.settings.file_scans.release_and_scan_again": "Liberar y analizar de nuevo",
  "admin.settings.file_scans.say_why_this_is_a_false": "Diga por qué es un falso positivo.",
  "admin.settings.file_scans.use_one_line_of_at_most":
    "Use una sola línea de {REASON_MAX} caracteres como máximo.",
  "admin.settings.file_scans.what_will_be_scanned_again_until":
    "{what} se analizará de nuevo. Hasta que ese análisis lo encuentre limpio, nadie puede abrirlo; si el antivirus sigue encontrando {signature}, vuelve a la cuarentena. Su nombre y motivo quedan registrados con los resultados del análisis del archivo.",
  "admin.settings.identifier_types.the_kinds_of_number_records":
    "Los tipos de número que llevan los registros (números de ingreso, números de objeto, etiquetas de caja), su formato y si se pueden mostrar en los sitios públicos. Cada organización tiene los suyos; para cambiar los de otra, primero trabaje en uno de sus sitios.",
  "admin.settings.identifier_types.loading": "Cargando…",
  "admin.settings.identifier_types.this_organization_has_no_id":
    "Esta organización aún no tiene tipos de número de ID.",
  "admin.settings.identifier_types.type": "Tipo",
  "admin.settings.identifier_types.format": "Formato",
  "admin.settings.identifier_types.new_numbers": "Números nuevos",
  "admin.settings.identifier_types.unique": "Único",
  "admin.settings.identifier_types.public": "Público",
  "admin.settings.identifier_types.any": "Cualquiera",
  "admin.settings.identifier_types.yes": "Sí",
  "admin.settings.identifier_types.staff_only": "Solo para el personal",
  "admin.settings.identifier_types.back_to_the_id_number": "Volver a los tipos de número de ID",
  "admin.settings.identifier_types.this_id_number_type_was":
    "Este tipo de número de ID se cambió en otro lugar después de que esta página lo leyó. Lo que escribió sigue aquí, pero no se puede guardar sobre la versión más nueva.",
  "admin.settings.identifier_types.load_the_latest_version_and":
    "Cargar la versión más reciente y descartar mis cambios",
  "admin.settings.identifier_types.id_number_type": "Tipo de número de ID",
  "admin.settings.identifier_types.new_id_number_type": "Nuevo tipo de número de ID",
  "admin.settings.identifier_types.key": "Clave",
  "admin.settings.identifier_types.records_name_the_type_of":
    "Los registros nombran el tipo de cada número con esto. No se puede cambiar después.",
  "admin.settings.identifier_types.name": "Nombre",
  "admin.settings.identifier_types.what_staff_see_such_as":
    "Lo que ve el personal, como Número de ingreso.",
  "admin.settings.identifier_types.optional_is_a_digit_a":
    "Opcional. # es un dígito, @ una letra, * cualquiera de los dos; '{'4'}' repite el anterior. Por ejemplo ####.### o DHS-#'{'4'}'.",
  "admin.settings.identifier_types.between_the_year_and_the": "Entre el año y el número",
  "admin.settings.identifier_types.starts_with": "Comienza con",
  "admin.settings.identifier_types.digits": "Dígitos",
  "admin.settings.identifier_types.how_many_digits_the_running":
    "Cuántos dígitos tiene el número consecutivo (1 a 9), con ceros a la izquierda.",
  "admin.settings.identifier_types.public_sites": "Sitios públicos",
  "admin.settings.identifier_types.numbers_of_this_type_may":
    "Los números de este tipo se pueden mostrar en los sitios públicos",
  "admin.settings.identifier_types.left_off_numbers_of_this":
    "Si no se marca, los números de este tipo son solo para el personal: nunca llegan a un sitio público.",
  "admin.settings.identifier_types.save": "Guardar",
  "admin.settings.identifier_types.the_server_checks_the_type":
    "El servidor comprueba el tipo antes de guardar. Los cambios que afectan números que ya tienen los registros, los números que aparecerían de inmediato en registros publicados y los registros publicados que un formato nuevo retiraría de los sitios públicos se enumeran primero para que usted los confirme.",
  "admin.settings.identifier_types.someone_else_changed_this_id":
    "Otra persona cambió este tipo de número de ID mientras usted lo editaba. Sus cambios no se guardaron.",
  "admin.settings.identifier_types.load_the_latest_version": "Cargar la versión más reciente",
  "admin.settings.identifier_types.the_id_number_type_wasn":
    "No se guardó el tipo de número de ID. Hay que corregir lo siguiente:",
  "admin.settings.identifier_types.saved": "Guardado.",
  "admin.settings.identifier_types.show_the_records_to_fix":
    "Mostrar los registros que hay que corregir",
  "admin.settings.identifier_types.leave_without_saving": "¿Salir sin guardar?",
  "admin.settings.identifier_types.you_have_changes_to_this":
    "Tiene cambios sin guardar en este tipo de número de ID.",
  "admin.settings.identifier_types.confirm_these_changes": "Confirme estos cambios",
  "admin.settings.identifier_types.that_is_too_many_to":
    " Son demasiados para enumerarlos uno por uno: al guardar se confirma ese número, y se le pregunta de nuevo si ha cambiado mientras tanto.",
  "admin.settings.identifier_types.show_these_records": "Mostrar estos registros",
  "admin.settings.identifier_types.the_list_of_published_records":
    "La lista de registros publicados que esto retira cambió desde la última vez que la vio (mientras tanto se publicó o cambió un registro). ",
  "admin.settings.identifier_types.show_the_records_this_takes":
    "Mostrar los registros que esto retira",
  "admin.settings.identifier_types.create_id_number_type": "Crear tipo de número de ID",
  "admin.settings.identifier_types.save_id_number_type": "Guardar tipo de número de ID",
  "admin.settings.identifier_types.id_number_types_of_organization_name":
    "Tipos de número de ID de {organizationName}",
  "admin.settings.identifier_types.there_is_no_id_number_type":
    "No hay ningún tipo de número de ID con esa clave en {organizationName}. {link}",
  "admin.settings.identifier_types.use_1_to_64_lower_case":
    "Use de 1 a 64 letras minúsculas, dígitos y guiones bajos, comenzando con una letra.",
  "admin.settings.identifier_types.key_key": "Clave {key}",
  "admin.settings.identifier_types.n_published_records_show_as_not":
    "{dropped, plural, one {# registro publicado aparece} other {# registros publicados aparecen}} como no disponible en los sitios públicos hasta que se {count, plural, one {corrija su número} other {corrijan sus números}}.",
  "admin.settings.identifier_types.leave_and_discard_my_changes": "Salir y descartar mis cambios",
  "admin.settings.identifier_types.stay_on_this_id_number_type":
    "Quedarse en este tipo de número de ID",
  "admin.settings.identifier_types.save_with_these_changes": "Guardar con estos cambios",
  "admin.settings.identifier_types.this_change_shows_at_once_on":
    "Este cambio aparece de inmediato en {publishedRecords, plural, one {# registro publicado} other {# registros publicados}} que {publishedRecords, plural, one {lleva un número} other {llevan números}} de este tipo.{what}",
  "admin.settings.identifier_types.now_n_published_records_would_show":
    "{count, plural, one {Ahora: 1 registro publicado aparecería como no disponible en los sitios públicos hasta que se corrija su número.} other {Ahora: # registros publicados aparecerían como no disponibles en los sitios públicos hasta que se corrijan sus números.}}",
  "admin.settings.map_settings.loading": "Cargando…",
  "admin.settings.map_settings.maps": "Mapas",
  "admin.settings.map_settings.a_page_s_map_block":
    "El bloque de mapa de una página muestra sus lugares sobre mosaicos de mapa del proveedor elegido aquí. El servidor del proveedor ve la dirección de todas las personas que ven una página con un mapa, así que indíquelo en el aviso de privacidad del sitio. Al personal que elige la posición de un registro en un mapa se le muestra el mapa del mismo proveedor. Sin proveedor, un bloque de mapa muestra solo su lista de lugares y las posiciones se escriben.",
  "admin.settings.map_settings.map_tiles": "Mosaicos del mapa",
  "admin.settings.map_settings.tile_address_required": "Dirección de los mosaicos (obligatoria)",
  "admin.settings.map_settings.an_https_address_with_z":
    "Una dirección https con '{'z'}', '{'x'}' y '{'y'}', como https://tile.example.org/'{'z'}'/'{'x'}'/'{'y'}'.png. Use solo un proveedor cuyas condiciones permitan este uso.",
  "admin.settings.map_settings.credit_shown_under_each_map":
    "Crédito que se muestra bajo cada mapa (obligatorio)",
  "admin.settings.map_settings.the_attribution_the_provider_s":
    "La atribución que piden las condiciones del proveedor.",
  "admin.settings.map_settings.link_for_the_credit_optional": "Enlace para el crédito (opcional)",
  "admin.settings.map_settings.closest_zoom_the_provider_offers":
    "Zoom más cercano que ofrece el proveedor",
  "admin.settings.map_settings.1_to_22_19_for": "1 a 22 (19 en la mayoría).",
  "admin.settings.map_settings.someone_else_changed_the_system":
    "Otra persona cambió la Configuración del sistema mientras usted la editaba.",
  "admin.settings.map_settings.load_their_version": "Cargar su versión",
  "admin.settings.map_settings.saved": "Guardado.",
  "admin.settings.map_settings.save_map_settings": "Guardar la configuración de mapas",
  "admin.settings.map_settings.for_changes_to_the_map_settings":
    "Para cambios en la configuración de mapas",
  "admin.settings.map_settings.open_street_map_the_default": "OpenStreetMap (el predeterminado)",
  "admin.settings.map_settings.another_provider": "Otro proveedor",
  "admin.settings.map_settings.no_maps": "Sin mapas",
  "admin.settings.map_settings.open_street_map_s_own_tile":
    "Los servidores de mosaicos de OpenStreetMap, con el crédito «{attribution}». Su política permite mapas como estos, vistos por personas; los mantienen voluntarios y pueden rechazar un uso intenso. Para un sitio con mucho tráfico, elija otro proveedor.",
  "admin.settings.omeka_details.back_to_the_template": "Volver a la plantilla",
  "admin.settings.omeka_details.back_to_the_templates": "Volver a las plantillas",
  "admin.settings.omeka_details.loading": "Cargando…",
  "admin.settings.omeka_details.items_copied_from_omeka_kept":
    "Los objetos copiados de Omeka guardaron algunos datos en sus notas del personal: el número del objeto, tipo, formato, idioma, editor, lugares, periodo, titular de los derechos y encabezamientos de materia. Al moverlos se agregan campos públicos para estos a la plantilla y cada línea que nombra uno de ellos pasa de las notas a su campo. Las demás líneas de las notas se quedan donde están y siguen siendo solo para el personal, incluidas las líneas de derechos. Una línea cuyos valores ya tiene el campo público también sale de las notas. Cada registro conserva sus versiones anteriores en su historial.",
  "admin.settings.omeka_details.the_template_or_a_record":
    "La plantilla o un registro cambió después de que se hizo este plan, así que no se movió nada más.",
  "admin.settings.omeka_details.plan_again": "Planificar de nuevo",
  "admin.settings.omeka_details.nothing_to_move_no_record":
    "Nada que mover: ningún registro de esta plantilla nombra un dato de Omeka en sus notas del personal, y la plantilla ya tiene todos los campos.",
  "admin.settings.omeka_details.the_template": "La plantilla",
  "admin.settings.omeka_details.public_fields_to_add": "Campos públicos que se agregarán",
  "admin.settings.omeka_details.dublin_core_terms_to_add":
    "Términos de Dublin Core que se agregarán (campos en los que ningún registro tiene aún un valor)",
  "admin.settings.omeka_details.left_alone_a_field_of":
    "Sin cambios: un campo con ese nombre es solo para el personal o de otra clase",
  "admin.settings.omeka_details.public_but_not_in_dublin":
    "Públicos, pero aún no en Dublin Core: asígnelos usted en la configuración de Dublin Core",
  "admin.settings.omeka_details.this_template_has_no_dublin":
    "Esta plantilla aún no tiene una correspondencia con Dublin Core, así que sus registros no aparecen en ningún sitio público. El traslado no agrega términos de Dublin Core; configure primero la correspondencia si los quiere.",
  "admin.settings.omeka_details.dublin_core": "Dublin Core",
  "admin.settings.omeka_details.records_whose_notes_name_omeka":
    "Registros cuyas notas nombran datos de Omeka",
  "admin.settings.omeka_details.move": "Mover",
  "admin.settings.omeka_details.published_records_show_the_moved":
    "Los registros publicados muestran los valores movidos en los sitios públicos una vez guardados. Si su organización revisa los cambios, el traslado de un registro publicado espera a un revisor.",
  "admin.settings.omeka_details.add_the_fields_only": "Solo agregar los campos",
  "admin.settings.omeka_details.move_the_omeka_details": "¿Mover los datos de Omeka?",
  "admin.settings.omeka_details.the_template_has_every_field":
    "La plantilla ya tiene todos los campos.",
  "admin.settings.omeka_details.no_record_is_moved": "No se mueve ningún registro.",
  "admin.settings.omeka_details.records_to_move": "Registros que se moverán",
  "admin.settings.omeka_details.a_change_of_it_already":
    "Ya hay un cambio suyo en espera de revisión, así que no se toca hasta que se decida.",
  "admin.settings.omeka_details.its_notes_don_t_mention":
    "Sus notas no mencionan Omeka: compruebe que estos son datos de Omeka antes de marcarlo.",
  "admin.settings.omeka_details.moves_to_public_fields": "Pasa a campos públicos",
  "admin.settings.omeka_details.stays_in_the_staff_notes": "Se queda en las notas del personal",
  "admin.settings.omeka_details.nothing_of_it_would_move": "No se movería nada de él.",
  "admin.settings.omeka_details.its_notes_repeat_values_its":
    "Sus notas repiten valores que sus campos públicos ya tienen: esas líneas salen de las notas, y no se muestra nada nuevo.",
  "admin.settings.omeka_details.done": "Listo.",
  "admin.settings.omeka_details.identifier": "Identificador",
  "admin.settings.omeka_details.type": "Tipo",
  "admin.settings.omeka_details.publisher": "Editor",
  "admin.settings.omeka_details.place_covered": "Lugar abarcado",
  "admin.settings.omeka_details.time_period": "Periodo",
  "admin.settings.omeka_details.rights_holder": "Titular de los derechos",
  "admin.settings.omeka_details.subject_heading_lcsh": "Encabezamiento de materia (LCSH)",
  "admin.settings.omeka_details.the_template_has_no_field_for":
    "la plantilla no tiene un campo para esto",
  "admin.settings.omeka_details.that_field_is_staff_only_in":
    "ese campo es solo para el personal en esta plantilla",
  "admin.settings.omeka_details.that_field_is_of_another_kind":
    "ese campo es de otra clase en esta plantilla",
  "admin.settings.omeka_details.a_value_doesn_t_fit_the":
    "un valor no cabe en el campo, o la línea también contiene una observación u otra etiqueta",
  "admin.settings.omeka_details.the_field_takes_one_value_and":
    "el campo admite un solo valor y la línea tiene varios",
  "admin.settings.omeka_details.the_field_takes_one_value_and_2":
    "el campo admite un solo valor y ya tiene uno distinto",
  "admin.settings.omeka_details.moved": "Trasladado.",
  "admin.settings.omeka_details.proposed_waits_for_a_reviewer_before":
    "Propuesto: espera a un revisor antes de que los sitios públicos lo muestren.",
  "admin.settings.omeka_details.nothing_left_to_move": "No queda nada por trasladar.",
  "admin.settings.omeka_details.not_moved_it_was_changed_after":
    "No se trasladó: se cambió después de preparar el plan. Vuelva a planificar.",
  "admin.settings.omeka_details.not_moved_a_change_of_it":
    "No se trasladó: ya hay un cambio pendiente de revisión.",
  "admin.settings.omeka_details.there_is_no_template_with_that":
    "No hay ninguna plantilla con esa clave en {organizationName}. {link}",
  "admin.settings.omeka_details.only_system_managers_can_move_the":
    "Solo los administradores del sistema pueden trasladar los datos de Omeka. {back}",
  "admin.settings.omeka_details.this_template_has_no_staff_only":
    "Esta plantilla no tiene un campo de notas solo para el personal llamado staff_notes, así que no hay datos de Omeka que trasladar desde él. {back}",
  "admin.settings.omeka_details.to_move_the_omeka_details_to":
    "Para trasladar los datos de Omeka a campos públicos",
  "admin.settings.omeka_details.omeka_details_for_key": "Datos de Omeka de {key}",
  "admin.settings.omeka_details.template_version_template_version_notes_field":
    "Versión de la plantilla {templateVersion} · campo de notas {notesField}",
  "admin.settings.omeka_details.records_records_number": "Registros ({records, number})",
  "admin.settings.omeka_details.tick_the_records_to_move_up":
    "Marque los registros que quiera trasladar, hasta {OMEKA_MOVE_LIMIT} a la vez. Los registros cuyas notas no mencionan Omeka no vienen marcados: sus etiquetas pueden significar otra cosa, así que lea primero sus valores. Marcados: {selected, number} de {movableCount, number}.",
  "admin.settings.omeka_details.move_the_details_of_n_records":
    "Trasladar los datos de {records, plural, one {# registro} other {# registros}}",
  "admin.settings.omeka_details.move_them": "Trasladarlos",
  "admin.settings.omeka_details.the_template_gains_n_public_fields":
    "La plantilla gana {fieldsToAdd, plural, one {# campo público} other {# campos públicos}}: {fieldsToAdd2}.",
  "admin.settings.omeka_details.n_records_move_the_values_listed":
    "{records, plural, one {# registro traslada} other {# registros trasladan}} los valores indicados, tal como el plan los muestra ahora; lo que haya cambiado desde entonces no se toca.",
  "admin.settings.omeka_details.field_as_term": "{field} como {term}",
  "admin.settings.omeka_details.dublin_core_gains_mapping_to_add":
    "Dublin Core gana {mappingToAdd}.",
  "admin.settings.omeka_details.title_record_id_version_version":
    "{title} ({recordId}, versión {version})",
  "admin.settings.omeka_details.line_line_field_stays_in_the":
    "La línea {line} ({field}) se queda en las notas del personal: {reason}.",
  "admin.settings.omeka_details.fields_added_fields_added": "Campos agregados: {fieldsAdded}.",
  "admin.settings.omeka_details.moved_count_number_waiting_for_a":
    "Trasladados: {count, number}. En espera de un revisor: {count2, number}.",
  "admin.settings.omeka_details.nothing_left_to_move_count_number":
    "No queda nada por trasladar: {count, number}.",
  "admin.settings.omeka_details.not_moved": "No se trasladó:",
  "admin.settings.omeka_details.not_moved_outcome": "No se trasladó ({outcome}).",
  "admin.settings.omeka_details.format": "Formato",
  "admin.settings.omeka_details.language": "Idioma",
  "admin.settings.publishing.loading": "Cargando…",
  "admin.settings.publishing.review_before_publishing": "Revisión antes de publicar",
  "admin.settings.publishing.the_review_step_is_on":
    "El paso de revisión está activado. Un registro se publica solo después de marcarse como listo para revisión, y los cambios en registros publicados esperan aprobación.",
  "admin.settings.publishing.the_review_step_is_off":
    "El paso de revisión está desactivado. Quien tenga permiso para publicar puede publicar un registro directamente desde un borrador.",
  "admin.settings.publishing.the_review_step_is_now": "El paso de revisión ahora está activado.",
  "admin.settings.publishing.the_review_step_is_now_2":
    "El paso de revisión ahora está desactivado.",
  "admin.settings.publishing.turn_the_review_step_off": "Desactivar el paso de revisión",
  "admin.settings.publishing.turn_the_review_step_on": "Activar el paso de revisión",
  "admin.settings.publishing.turn_the_review_step_on_2": "¿Activar el paso de revisión?",
  "admin.settings.publishing.turn_the_review_step_off_2": "¿Desactivar el paso de revisión?",
  "admin.settings.publishing.records_can_then_be_published":
    "Los registros podrán publicarse de nuevo directamente desde un borrador. Los registros y cambios que ya esperan revisión siguen como están hasta que alguien los publique o apruebe.",
  "admin.settings.publishing.from_then_on_a_record":
    "A partir de entonces, un registro debe marcarse como listo para revisión antes de publicarse, y los cambios en registros publicados esperan aprobación. Los registros ya publicados siguen publicados.",
  "admin.settings.publishing.to_change_the_review_step": "Para cambiar el paso de revisión",
  "admin.settings.publishing.for_organization_name_only": "Solo para {organizationName}.",
  "admin.settings.publishing.last_changed_on_day": "Último cambio el {day}.",
  "admin.settings.publishing.turn_it_on": "Activarlo",
  "admin.settings.publishing.turn_it_off": "Desactivarlo",
  "admin.settings.record_links.a_record_that_can_t":
    "Un registro que no se puede abrir ahora (es posible que se haya eliminado o movido).",
  "admin.settings.record_links.loading": "Cargando…",
  "admin.settings.record_links.untitled_record": "Registro sin título",
  "admin.settings.record_links.hide_replace": "Ocultar {replace}",
  "admin.settings.record_links.title_it_belongs_to_no_site":
    "{title} (no pertenece a ningún sitio)",
  "admin.settings.record_links.and_n_more_records":
    "y {ids, plural, one {# registro más} other {# registros más}}.",
  "admin.settings.record_types.the_names_catalogers_choose_from":
    "Los nombres que eligen los catalogadores al crear un registro, como Historia oral o Diapositiva de linterna. Cada uno es una de las seis clases de registro e inicia los registros nuevos a partir de una plantilla. Cada organización tiene los suyos; para cambiar los de otra organización, trabaje primero en uno de sus sitios.",
  "admin.settings.record_types.loading": "Cargando…",
  "admin.settings.record_types.this_organization_has_no_record":
    "Esta organización aún no tiene tipos de registro.",
  "admin.settings.record_types.type": "Tipo",
  "admin.settings.record_types.kind_of_record": "Clase de registro",
  "admin.settings.record_types.starts_from_template": "Parte de la plantilla",
  "admin.settings.record_types.back_to_the_record_types": "Volver a los tipos de registro",
  "admin.settings.record_types.record_type": "Tipo de registro",
  "admin.settings.record_types.new_record_type": "Nuevo tipo de registro",
  "admin.settings.record_types.key": "Clave",
  "admin.settings.record_types.records_name_their_type_by":
    "Los registros indican su tipo con esto, como oral-history. No se puede cambiar después.",
  "admin.settings.record_types.name": "Nombre",
  "admin.settings.record_types.what_catalogers_see_such_as":
    "Lo que ven los catalogadores, como Historia oral.",
  "admin.settings.record_types.description": "Descripción",
  "admin.settings.record_types.optional_help_for_catalogers_choosing":
    "Opcional. Ayuda para que los catalogadores elijan un tipo.",
  "admin.settings.record_types.icon": "Icono",
  "admin.settings.record_types.every_record_of_this_type":
    "Todos los registros de este tipo son de esta clase. Esta decide los campos del registro y dónde se puede archivar.",
  "admin.settings.record_types.no_template_for_this_kind": "No hay plantilla para esta clase",
  "admin.settings.record_types.choose_a_template": "Elija una plantilla",
  "admin.settings.record_types.the_template_a_new_record":
    "La plantilla que sigue un registro nuevo de este tipo. Solo se muestran las plantillas para esta clase de registro.",
  "admin.settings.record_types.make_one_under_templates": "Cree una en Plantillas",
  "admin.settings.record_types.records_already_of_this_type":
    "Los registros que ya son de este tipo conservan su propia clase. Si alguno es de una clase distinta de la nueva, se le pedirá que confirme, y esos registros no pasarán sus comprobaciones hasta que se cambien a otro tipo.",
  "admin.settings.record_types.save": "Guardar",
  "admin.settings.record_types.the_server_checks_the_type":
    "El servidor revisa el tipo antes de guardarlo. El nombre, la descripción y la plantilla no cambian nada en los registros que ya tienen este tipo.",
  "admin.settings.record_types.someone_else_changed_this_record":
    "Otra persona cambió este tipo de registro mientras usted lo editaba. No se guardaron sus cambios.",
  "admin.settings.record_types.load_the_latest_version": "Cargar la versión más reciente",
  "admin.settings.record_types.the_record_type_wasn_t":
    "No se guardó el tipo de registro. Vea los campos marcados arriba.",
  "admin.settings.record_types.saved": "Guardado.",
  "admin.settings.record_types.leave_without_saving": "¿Salir sin guardar?",
  "admin.settings.record_types.you_have_changes_to_this":
    "Tiene cambios sin guardar en este tipo de registro.",
  "admin.settings.record_types.confirm_this_change": "Confirmar este cambio",
  "admin.settings.record_types.create_record_type": "Crear tipo de registro",
  "admin.settings.record_types.save_record_type": "Guardar tipo de registro",
  "admin.settings.record_types.record_types_of_organization_name":
    "Tipos de registro de {organizationName}",
  "admin.settings.record_types.there_is_no_record_type_with":
    "No hay ningún tipo de registro con esa clave en {organizationName}. {link}",
  "admin.settings.record_types.use_1_to_64_lower_case":
    "Use de 1 a 64 letras minúsculas, dígitos, guiones y guiones bajos, comenzando por una letra.",
  "admin.settings.record_types.key_key": "Clave {key}",
  "admin.settings.record_types.no_icon_chosen_the_type_s":
    "No se eligió un icono: lo decide el nombre del tipo, como antes.",
  "admin.settings.record_types.no_template_applies_to_kind_records":
    "Aún no hay ninguna plantilla para registros de la clase {kind}. {link} primero.",
  "admin.settings.record_types.the_record_type_wasn_t_saved":
    "No se guardó el tipo de registro. Hay que corregir esto:",
  "admin.settings.record_types.leave_and_discard_my_changes": "Salir y descartar mis cambios",
  "admin.settings.record_types.stay_on_this_record_type": "Seguir en este tipo de registro",
  "admin.settings.record_types.save_with_this_change": "Guardar con este cambio",
  "admin.settings.relationship_types.none_ticked_any_kind_of":
    "Ninguna marcada: cualquier clase de registro.",
  "admin.settings.relationship_types.a_new_relationship_type": "Un nuevo tipo de relación",
  "admin.settings.relationship_types.key": "Clave",
  "admin.settings.relationship_types.lowercase_letters_digits_and_it":
    "Letras minúsculas, dígitos y _; nunca cambia. Por ejemplo, photographed.",
  "admin.settings.relationship_types.read_from_the_record_that":
    "Se lee desde el registro que tiene el enlace",
  "admin.settings.relationship_types.for_example_photographed": "Por ejemplo, fotografió.",
  "admin.settings.relationship_types.read_from_the_record_linked":
    "Se lee desde el registro enlazado",
  "admin.settings.relationship_types.for_example_photographed_by": "Por ejemplo, fotografiado por.",
  "admin.settings.relationship_types.kinds_can_be_added_never":
    "Se pueden agregar clases, nunca quitar: los enlaces ya creados con este tipo deben seguir siendo válidos.",
  "admin.settings.relationship_types.save": "Guardar",
  "admin.settings.relationship_types.cancel": "Cancelar",
  "admin.settings.relationship_types.relationship_types": "Tipos de relación",
  "admin.settings.relationship_types.no_relationship_types_yet": "Aún no hay tipos de relación.",
  "admin.settings.relationship_types.one_way": "En un sentido",
  "admin.settings.relationship_types.the_other_way": "En el otro sentido",
  "admin.settings.relationship_types.from": "Desde",
  "admin.settings.relationship_types.to": "Hacia",
  "admin.settings.relationship_types.change": "Cambiar",
  "admin.settings.relationship_types.add_a_relationship_type": "Agregar un tipo de relación",
  "admin.settings.relationship_types.objects": "Objetos",
  "admin.settings.relationship_types.archival_units": "Unidades archivísticas",
  "admin.settings.relationship_types.files": "Archivos",
  "admin.settings.relationship_types.people_and_organizations": "Personas y organizaciones",
  "admin.settings.relationship_types.places": "Lugares",
  "admin.settings.relationship_types.events": "Eventos",
  "admin.settings.relationship_types.only_system_managers_change_relationship_types":
    "Solo los administradores del sistema cambian los tipos de relación.",
  "admin.settings.relationship_types.someone_else_saved_this_since_you":
    "Otra persona guardó esto después de que usted lo abrió. Vuelva a cargarlo.",
  "admin.settings.relationship_types.any_record": "cualquier registro",
  "admin.settings.relationship_types.change_label": "Cambiar {label}",
  "admin.settings.relationship_types.records_that_may_hold_such_a":
    "Registros que pueden tener un enlace así",
  "admin.settings.relationship_types.records_such_a_link_may_point":
    "Registros a los que puede apuntar un enlace así",
  "admin.settings.relationship_types.photographed": "fotografió",
  "admin.settings.relationship_types.photographed_by": "fotografiado por",
  "admin.settings.relationship_types.kinds_of_link_between_records_read":
    "Clases de enlace entre registros, que se leen en ambos sentidos: un fotógrafo «{name}» una copia, y la copia «{name2}» el fotógrafo. Un enlace entre registros puede nombrar una por su clave.",
  "admin.settings.settings.system_settings": "Configuración del sistema",
  "admin.settings.settings.only_system_managers_can_see":
    "Solo los administradores del sistema pueden ver o cambiar la Configuración del sistema. Pida ayuda a uno si hay que cambiar algo aquí.",
  "admin.settings.settings.settings_for_the_whole_of":
    "Configuración de todo Oculus, para todas las organizaciones y sitios. Solo los administradores del sistema la ven. Agregar o cambiar el nombre de un sitio, cambiar las reglas de inicio de sesión, la zona horaria o la configuración de los instrumentos de descripción, y activar o desactivar el paso de revisión, le piden de nuevo la contraseña si inició sesión hace tiempo.",
  "admin.settings.settings.sites": "Sitios",
  "admin.settings.settings.templates": "Plantillas",
  "admin.settings.settings.id_numbers": "Números de identificación",
  "admin.settings.settings.relationships": "Relaciones",
  "admin.settings.settings.custom_roles": "Roles personalizados",
  "admin.settings.settings.record_types": "Tipos de registro",
  "admin.settings.settings.sign_in_rules": "Reglas de inicio de sesión",
  "admin.settings.settings.publishing": "Publicación",
  "admin.settings.settings.maps": "Mapas",
  "admin.settings.settings.api_keys": "Claves de API",
  "admin.settings.settings.time_zone": "Zona horaria",
  "admin.settings.settings.finding_aids": "Instrumentos de descripción",
  "admin.settings.settings.virus_scanning": "Análisis antivirus",
  "admin.settings.settings.updates": "Actualizaciones",
  "admin.settings.settings.removed_files": "Archivos quitados",
  "admin.settings.settings.backups": "Copias de seguridad",
  "admin.settings.settings.claude": "Claude",
  "admin.settings.settings.problems": "Problemas",
  "admin.settings.settings.health": "Estado del sistema",
  "admin.settings.settings.save_name": "Guardar nombre",
  "admin.settings.settings.cancel": "Cancelar",
  "admin.settings.settings.rename": "Cambiar nombre",
  "admin.settings.settings.each_site_keeps_its_own":
    "Cada sitio tiene sus propios objetos, personas y páginas públicas. Cada sitio pertenece a una organización.",
  "admin.settings.settings.there_are_no_sites_yet": "Aún no hay sitios.",
  "admin.settings.settings.site": "Sitio",
  "admin.settings.settings.organization": "Organización",
  "admin.settings.settings.public_address": "Dirección pública",
  "admin.settings.settings.public_site": "Sitio público",
  "admin.settings.settings.password": "Contraseña",
  "admin.settings.settings.actions": "Acciones",
  "admin.settings.settings.add_a_site": "Agregar un sitio",
  "admin.settings.settings.site_name": "Nombre del sitio",
  "admin.settings.settings.for_example_digital_archive_you":
    "Por ejemplo: Archivo digital. Puede cambiarlo después.",
  "admin.settings.settings.public_address_name": "Nombre de la dirección pública",
  "admin.settings.settings.it_has_no_public_address":
    "Aún no tiene dirección pública: asígnele una en la lista de arriba. ",
  "admin.settings.settings.add_site": "Agregar sitio",
  "admin.settings.settings.loading": "Cargando…",
  "admin.settings.settings.these_apply_to_sessions_started":
    "Se aplican a las sesiones iniciadas después de un cambio; quienes ya iniciaron sesión conservan las suyas, salvo que una regla que deje de permitir el acceso solo con contraseña les cierra la sesión de inmediato (también a usted, si así la inició).",
  "admin.settings.settings.sign_out_after_this_many":
    "Cerrar sesión tras esta cantidad de minutos sin uso",
  "admin.settings.settings.5_to_720_minutes_30":
    "De 5 a 720 minutos (30 de forma predeterminada). Un minuto antes aparece un aviso. No puede superar el límite de al lado.",
  "admin.settings.settings.sign_out_after_this_many_2":
    "Cerrar sesión tras esta cantidad de minutos en total",
  "admin.settings.settings.60_to_1_440_minutes": "De 60 a 1,440 minutos (24 horas).",
  "admin.settings.settings.ways_people_may_sign_in":
    "Formas en que se puede iniciar sesión (al menos una)",
  "admin.settings.settings.an_emailed_code_is_easier":
    "Un código por correo es más fácil; una aplicación de autenticación es más segura: cualquiera que pueda leer el correo de una persona, o que tenga la contraseña de la base de datos, puede superar un código enviado por correo. Quienes ya lo configuraron conservan su método y lo usan mientras esté marcado; con «Solo contraseña» marcado y su método sin marcar, inician sesión solo con la contraseña (su configuración se conserva para cuando se vuelva a marcar). Para los códigos por correo, el correo de Oculus debe estar configurado.",
  "admin.settings.settings.with_password_only_allowed_anyone":
    "Si se permite solo la contraseña, cualquiera que averigüe la contraseña de alguien del personal podrá entrar: no se pide nada más a quienes no han configurado un código, o cuyo método (aplicación de autenticación o código por correo) no está marcado aquí, incluidos los administradores del sistema. Solo quienes tienen un método que sigue marcado necesitan todavía su código.",
  "admin.settings.settings.choose_at_least_one_way": "Elija al menos una forma de iniciar sesión.",
  "admin.settings.settings.someone_else_changed_these_rules":
    "Otra persona cambió estas reglas mientras usted las editaba.",
  "admin.settings.settings.load_their_version": "Cargar su versión",
  "admin.settings.settings.saved": "Guardado.",
  "admin.settings.settings.save_sign_in_rules": "Guardar reglas de inicio de sesión",
  "admin.settings.settings.only_system_managers_can_change_this":
    "Solo los administradores del sistema pueden cambiar esto.",
  "admin.settings.settings.that_isn_t_there_any_more":
    "Eso ya no está ahí. Vuelva a cargar la página.",
  "admin.settings.settings.these_need_fixing": "Hay que corregir esto:",
  "admin.settings.settings.for_changes_to_sites": "Para cambios en los sitios",
  "admin.settings.settings.new_name_for_site_name": "Nuevo nombre de {siteName}",
  "admin.settings.settings.renamed": "Nombre cambiado.",
  "admin.settings.settings.switch_to_organization_name_to_manage":
    "Cambie a {organizationName} para administrarlo",
  "admin.settings.settings.for_site_name": "para {siteName}",
  "admin.settings.settings.site_settings": "Configuración del sitio",
  "admin.settings.settings.rename_site_name": "Cambiar el nombre de {siteName}",
  "admin.settings.settings.the_site_s_public_pages_will":
    "Las páginas públicas del sitio estarán en {pathBase}{what}/. Letras minúsculas, dígitos y guiones simples. Déjelo vacío para que se cree a partir del nombre del sitio. Puede cambiarlo después.",
  "admin.settings.settings.it_will_belong_to_organization_name":
    "Pertenecerá a {organizationName}.",
  "admin.settings.settings.its_public_pages_are_at_path":
    "Sus páginas públicas están en {pathBase}{publicPath}/.",
  "admin.settings.settings.added_the_site_made_what_it":
    "Se agregó el sitio «{made}». {what}Comienza con páginas en borrador (Acerca de, Nuestras colecciones, Investigación, Contacto y más), menús y un pie de página: complete el texto entre corchetes en Diseño del sitio y luego publique. Después, asigne a las personas un rol en él.",
  "admin.settings.settings.for_changes_to_the_sign_in":
    "Para cambios en las reglas de inicio de sesión",
  "admin.settings.settings.password_only_no_code_for_people":
    "Solo contraseña (sin código para quienes no lo han configurado o cuyo método no está marcado)",
  "admin.settings.settings.password_and_an_emailed_code": "Contraseña y un código por correo",
  "admin.settings.settings.password_and_a_code_from_an":
    "Contraseña y un código de una aplicación de autenticación",
  "admin.settings.site_password.couldn_t_check": "No se pudo comprobar",
  "admin.settings.site_password.checking": "Comprobando…",
  "admin.settings.site_password.has_a_password": "Tiene contraseña",
  "admin.settings.site_password.no_password": "Sin contraseña",
  "admin.settings.site_password.the_same_password_again": "La misma contraseña otra vez",
  "admin.settings.site_password.save_password": "Guardar contraseña",
  "admin.settings.site_password.cancel": "Cancelar",
  "admin.settings.site_password.remove_password": "Quitar contraseña",
  "admin.settings.site_password.keep_it": "Conservarla",
  "admin.settings.site_password.change_password": "Cambiar contraseña",
  "admin.settings.site_password.set_password": "Establecer contraseña",
  "admin.settings.site_password.remove": "Quitar",
  "admin.settings.site_password.the_password_of_site_name_can":
    "La contraseña de {siteName} ya no se puede comprobar, así que nadie con un rol allí puede abrir el sitio. Establézcala de nuevo.",
  "admin.settings.site_password.the_password_of_site_name_is":
    "La contraseña de {siteName} está guardada con una protección antigua. Establézcala de nuevo (puede ser la misma; el personal la escribirá una vez más) para que siga funcionando después de una actualización posterior.",
  "admin.settings.site_password.for_changes_to_a_site_s":
    "Para cambios en la contraseña de un sitio",
  "admin.settings.site_password.password_saved_staff_enter_it_the":
    "Contraseña guardada. El personal la escribirá la próxima vez que abra el sitio.",
  "admin.settings.site_password.password_removed_anyone_with_a_role":
    "Contraseña quitada. Cualquiera con un rol en el sitio puede abrirlo.",
  "admin.settings.site_password.this_site_had_no_password_any":
    "Este sitio ya no tenía contraseña.",
  "admin.settings.site_password.the_two_passwords_aren_t_the": "Las dos contraseñas no coinciden.",
  "admin.settings.site_password.new_password_for_site_name": "Nueva contraseña de {siteName}",
  "admin.settings.site_password.at_least_min_length_number_characters":
    "Al menos {MIN_LENGTH, number} caracteres. El personal que trabaja en este sitio la comparte, así que use una frase que no sea el nombre del sitio.",
  "admin.settings.site_password.remove_the_password_of_site_name":
    "Quitar la contraseña de {siteName}",
  "admin.settings.site_password.remove_the_password_anyone_with_a":
    "¿Quitar la contraseña? Cualquiera con un rol en {siteName} lo abrirá sin ella.",
  "admin.settings.site_password.what_of_site_name": "{what} de {siteName}",
  "admin.settings.site_public_path.save_address": "Guardar dirección",
  "admin.settings.site_public_path.cancel": "Cancelar",
  "admin.settings.site_public_path.this_site_has_no_public":
    "Este sitio aún no tiene dirección pública.",
  "admin.settings.site_public_path.give_it_an_address": "Asignarle una dirección",
  "admin.settings.site_public_path.change_address": "Cambiar dirección",
  "admin.settings.site_public_path.for_changes_to_a_site_s":
    "Para cambios en la dirección pública de un sitio",
  "admin.settings.site_public_path.address_taken_away_the_site_has":
    "Se retiró la dirección. Ahora el sitio no tiene dirección pública.",
  "admin.settings.site_public_path.saved_the_site_is_at_base":
    "Guardado. El sitio ahora está en {base}{publicPath}/.",
  "admin.settings.site_public_path.saved_the_site_is_at_base_2":
    "Guardado. El sitio ahora está en {base}{publicPath}/; los enlaces a /{now}/ se envían allí.",
  "admin.settings.site_public_path.base_now_set_in_the_server":
    "{base}{now}/ (definida en el archivo de configuración del servidor, OCULUS_PATH_SITES)",
  "admin.settings.site_public_path.public_address_name_for_site_name":
    "Nombre de la dirección pública de {siteName}",
  "admin.settings.site_public_path.the_site_will_be_at_base":
    "El sitio estará en {base}{what}/. Letras minúsculas, dígitos y guiones simples. Déjelo vacío para quitar la dirección.",
  "admin.settings.site_public_path.give_site_name_a_public_address":
    "Asignar una dirección pública a {siteName}",
  "admin.settings.site_public_path.change_the_public_address_of_site":
    "Cambiar la dirección pública de {siteName}",
  "admin.settings.starter_links.back_to_the_template": "Volver a la plantilla",
  "admin.settings.starter_links.back_to_the_templates": "Volver a las plantillas",
  "admin.settings.starter_links.loading": "Cargando…",
  "admin.settings.starter_links.the_starter_item_template_has":
    "La plantilla inicial de objetos tiene tres campos públicos que enlazan con otros registros: Creador (una persona u organización), Lugar y Objetos relacionados. Esto agrega los que le faltan a esta plantilla, después de su último campo público, y los agrega a Dublin Core donde ningún registro tiene aún un valor. No se quita ni se cambia nada, y no se guarda ningún registro. Un enlace aparece en un sitio público solo cuando el registro que nombra está publicado en ese sitio; los campos de texto simple Creador y Lugar quedan como están.",
  "admin.settings.starter_links.done": "Listo.",
  "admin.settings.starter_links.no_field_needed_adding": " No fue necesario agregar ningún campo.",
  "admin.settings.starter_links.the_template_was_changed_after":
    "La plantilla se cambió después de preparar este plan, así que no se agregó nada.",
  "admin.settings.starter_links.plan_again": "Planificar de nuevo",
  "admin.settings.starter_links.the_fields_were_added_but":
    "Se agregaron los campos, pero no sus entradas de Dublin Core. Ejecútelo de nuevo para terminar.",
  "admin.settings.starter_links.nothing_to_add_this_template":
    "No hay nada que agregar: esta plantilla ya tiene los campos de enlace iniciales.",
  "admin.settings.starter_links.the_template": "La plantilla",
  "admin.settings.starter_links.fields_to_add": "Campos por agregar",
  "admin.settings.starter_links.dublin_core_entries_to_add":
    "Entradas de Dublin Core por agregar (campos en los que ningún registro tiene aún un valor)",
  "admin.settings.starter_links.held_records_still_hold_values":
    "Retenido: hay registros que aún tienen valores en un campo anterior con ese nombre, así que una persona debe resolverlo en el editor de plantillas",
  "admin.settings.starter_links.left_alone_a_field_of":
    "Sin cambios: hay un campo con ese nombre que es solo para el personal o de otra clase",
  "admin.settings.starter_links.public_but_not_in_dublin":
    "Públicos, pero aún no en Dublin Core: asígnelos usted en la configuración de Dublin Core",
  "admin.settings.starter_links.this_template_has_no_dublin":
    "Esta plantilla aún no tiene una correspondencia con Dublin Core, así que sus registros no se muestran en ningún sitio público. No se agregan entradas de Dublin Core; configure primero la correspondencia si las quiere.",
  "admin.settings.starter_links.dublin_core": "Dublin Core",
  "admin.settings.starter_links.add": "Agregar",
  "admin.settings.starter_links.add_the_starter_link_fields":
    "Agregar los campos de enlace iniciales",
  "admin.settings.starter_links.add_the_starter_link_fields_2":
    "¿Agregar los campos de enlace iniciales?",
  "admin.settings.starter_links.the_template_has_every_field":
    "La plantilla ya tiene todos los campos.",
  "admin.settings.starter_links.creator_linked_record": "Creador (registro enlazado)",
  "admin.settings.starter_links.place_linked_record": "Lugar (registro enlazado)",
  "admin.settings.starter_links.related_items": "Objetos relacionados",
  "admin.settings.starter_links.there_is_no_template_with_that":
    "No hay ninguna plantilla con esa clave en {organizationName}. {link}",
  "admin.settings.starter_links.only_system_managers_can_add_the":
    "Solo los administradores del sistema pueden agregar los campos de enlace iniciales. {back}",
  "admin.settings.starter_links.the_starter_link_fields_are_for":
    "Los campos de enlace iniciales son para plantillas de objetos, unidades archivísticas o recursos digitales, y esta plantilla es para otra cosa. {back}",
  "admin.settings.starter_links.to_add_the_starter_link_fields":
    "Para agregar los campos de enlace iniciales a esta plantilla",
  "admin.settings.starter_links.starter_link_fields_for_key": "Campos de enlace iniciales de {key}",
  "admin.settings.starter_links.template_version_template_version":
    "Versión de la plantilla {templateVersion}",
  "admin.settings.starter_links.fields_added_fields_added": "Campos agregados: {fieldsAdded}.",
  "admin.settings.starter_links.field_as_term": "{field} como {term}",
  "admin.settings.starter_links.dublin_core_gained_mapping_added":
    "Dublin Core ganó {mappingAdded}.",
  "admin.settings.starter_links.add_them": "Agregarlos",
  "admin.settings.starter_links.the_template_gains_n_public_fields":
    "La plantilla gana {fieldsToAdd, plural, one {# campo público} other {# campos públicos}}: {fieldsToAdd2}.",
  "admin.settings.starter_links.dublin_core_gains_mapping_to_add":
    "Dublin Core gana {mappingToAdd}.",
  "admin.settings.system_health.health": "Estado del sistema",
  "admin.settings.system_health.what_this_server_lets_oculus":
    "Lo que este servidor permite hacer a Oculus. Oculus prueba cada cosa de verdad e indica de qué forma funciona aquí, qué falta y cómo solucionarlo. No se cambia nada y no se muestra el valor de ningún ajuste.",
  "admin.settings.system_health.checking": "Comprobando…",
  "admin.settings.system_health.check_now": "Comprobar ahora",
  "admin.settings.system_health.checking_this_can_take_up":
    "Comprobando… esto puede tardar hasta medio minuto.",
  "admin.settings.system_health.each_feature": "Cada función",
  "admin.settings.system_health.changed": "Cambios",
  "admin.settings.system_health.to_do_better": "Para mejorar: ",
  "admin.settings.system_health.how_to_fix": "Cómo solucionarlo: ",
  "admin.settings.system_health.works": "Funciona",
  "admin.settings.system_health.works_another_way": "Funciona de otra forma",
  "admin.settings.system_health.something_is_missing": "Falta algo",
  "admin.settings.system_health.can_t_work_here": "No puede funcionar aquí",
  "admin.settings.system_health.n_things_stop_oculus_from_working":
    "{stops, plural, one {# cosa impide} other {# cosas impiden}} que Oculus funcione por completo aquí. {stops, plural, one {Soluciónela} other {Soluciónelas}} primero.",
  "admin.settings.system_health.oculus_works_here_n_things_are":
    "Oculus funciona aquí; {warnings, plural, one {falta # cosa} other {faltan # cosas}}.",
  "admin.settings.system_health.everything_oculus_needs_works_here":
    "Todo lo que Oculus necesita funciona aquí.",
  "admin.settings.system_health.last_checked_value_oculus_version":
    "Última comprobación: {value}, Oculus {version}",
  "admin.settings.system_health.in_use_using": "En uso: {using}.",
  "admin.settings.system_health.name_to_locale_date_string_it":
    "{name} {toLocaleDateString}: estaba en «{word}», con {using}.",
  "admin.settings.system_problems.problems": "Problemas",
  "admin.settings.system_problems.errors_and_failed_checks_oculus":
    "Errores y comprobaciones fallidas que Oculus detectó en sí mismo. Solo indican dónde algo salió mal y en qué parte del código; nunca incluyen registros, personas ni lo que alguien escribió.",
  "admin.settings.system_problems.run_the_checks_now": "Ejecutar las comprobaciones ahora",
  "admin.settings.system_problems.show": "Mostrar",
  "admin.settings.system_problems.check_results": "Resultados de las comprobaciones",
  "admin.settings.system_problems.loading": "Cargando…",
  "admin.settings.system_problems.no_problems_recorded": "No hay problemas registrados.",
  "admin.settings.system_problems.hide_details": "Ocultar detalles",
  "admin.settings.system_problems.details": "Detalles",
  "admin.settings.system_problems.code_locations": "Ubicaciones en el código",
  "admin.settings.system_problems.state": "Estado",
  "admin.settings.system_problems.note": "Nota",
  "admin.settings.system_problems.save": "Guardar",
  "admin.settings.system_problems.ask_claude_to_diagnose": "Pedir a Claude un diagnóstico",
  "admin.settings.system_problems.report_to_oculus_developers_opens":
    "Informar a los desarrolladores de Oculus (abre GitHub; usted lo revisa antes de enviarlo)",
  "admin.settings.system_problems.server": "Servidor",
  "admin.settings.system_problems.a_request": "Una solicitud",
  "admin.settings.system_problems.the_admin_in_a_browser": "La administración en un navegador",
  "admin.settings.system_problems.a_background_job": "Una tarea en segundo plano",
  "admin.settings.system_problems.a_check": "Una comprobación",
  "admin.settings.system_problems.open": "Abierto",
  "admin.settings.system_problems.diagnosed": "Diagnosticado",
  "admin.settings.system_problems.fixed": "Corregido",
  "admin.settings.system_problems.ignored": "Ignorado",
  "admin.settings.system_problems.all_but_ignored": "Todos menos los ignorados",
  "admin.settings.system_problems.everything": "Todos",
  "admin.settings.system_problems.source_n_times_last_problem_state":
    "{source} · {occurrences, plural, one {# vez} other {# veces}} · última: {problem} · {state}",
  "admin.settings.system_problems.code_error_code": "Código {errorCode}.",
  "admin.settings.system_problems.first_seen_problem_what":
    "Visto por primera vez: {problem}.{what}",
  "admin.settings.template_editor.a_template_says_which_fields":
    "Una plantilla indica qué campos tiene una clase de registro. Cada organización tiene las suyas; para cambiar las de otra organización, trabaje primero en uno de sus sitios.",
  "admin.settings.template_editor.loading": "Cargando…",
  "admin.settings.template_editor.this_organization_has_no_templates":
    "Esta organización aún no tiene plantillas.",
  "admin.settings.template_editor.template": "Plantilla",
  "admin.settings.template_editor.for": "Para",
  "admin.settings.template_editor.fields": "Campos",
  "admin.settings.template_editor.version": "Versión",
  "admin.settings.template_editor.start_from_a_standard": "Comenzar a partir de una norma",
  "admin.settings.template_editor.a_new_template_with_a":
    "Una plantilla nueva con los campos de una norma, cada uno con la cita de su elemento, y su correspondencia con Dublin Core. DACS es la opción habitual en Estados Unidos; ISAD(G) es la norma internacional y RAD es la de Canadá.",
  "admin.settings.template_editor.standard": "Norma",
  "admin.settings.template_editor.choose_a_standard": "Elija una norma",
  "admin.settings.template_editor.key": "Clave",
  "admin.settings.template_editor.records_name_their_template_by":
    "Los registros indican su plantilla con esto. No se puede cambiar después.",
  "admin.settings.template_editor.name": "Nombre",
  "admin.settings.template_editor.optional_the_standard_s_name":
    "Opcional. Si se deja vacío, se usa el nombre de la norma.",
  "admin.settings.template_editor.making_the_template": "Creando la plantilla…",
  "admin.settings.template_editor.make_the_template": "Crear la plantilla",
  "admin.settings.template_editor.back_to_the_templates": "Volver a las plantillas",
  "admin.settings.template_editor.new_template": "Nueva plantilla",
  "admin.settings.template_editor.dublin_core_mapping": "Correspondencia con Dublin Core",
  "admin.settings.template_editor.omeka_details_in_staff_notes":
    "Datos de Omeka en las notas del personal",
  "admin.settings.template_editor.starter_link_fields": "Campos de enlace iniciales",
  "admin.settings.template_editor.description": "Descripción",
  "admin.settings.template_editor.optional_shown_to_staff_choosing":
    "Opcional. Se muestra al personal cuando elige una plantilla.",
  "admin.settings.template_editor.used_for": "Se usa para",
  "admin.settings.template_editor.no_fields_yet": "Aún no hay campos.",
  "admin.settings.template_editor.save": "Guardar",
  "admin.settings.template_editor.the_server_checks_the_template":
    "El servidor revisa la plantilla antes de guardarla. Los cambios en campos que los registros ya usan, y los cambios que muestran valores en registros publicados, se enumeran para que los confirme primero.",
  "admin.settings.template_editor.someone_else_saved_this_template":
    "Otra persona guardó esta plantilla mientras usted la editaba. No se guardaron sus cambios.",
  "admin.settings.template_editor.load_the_latest_version": "Cargar la versión más reciente",
  "admin.settings.template_editor.the_template_wasn_t_saved":
    "No se guardó la plantilla. Hay que corregir esto:",
  "admin.settings.template_editor.saved": "Guardado.",
  "admin.settings.template_editor.leave_without_saving": "¿Salir sin guardar?",
  "admin.settings.template_editor.you_have_changes_to_this":
    "Tiene cambios sin guardar en esta plantilla.",
  "admin.settings.template_editor.confirm_these_changes": "Confirmar estos cambios",
  "admin.settings.template_editor.show_these_records": "Mostrar estos registros",
  "admin.settings.template_editor.create_template": "Crear plantilla",
  "admin.settings.template_editor.save_template": "Guardar plantilla",
  "admin.settings.template_editor.move_up": "Mover arriba",
  "admin.settings.template_editor.move_down": "Mover abajo",
  "admin.settings.template_editor.remove": "Quitar",
  "admin.settings.template_editor.records_store_the_value_under":
    "Los registros guardan el valor con este nombre. No se puede cambiar una vez guardado.",
  "admin.settings.template_editor.records_store_the_value_under_2":
    "Los registros guardan el valor con este nombre, así que no se puede cambiar.",
  "admin.settings.template_editor.label": "Etiqueta",
  "admin.settings.template_editor.kind": "Clase",
  "admin.settings.template_editor.who_sees_it": "Quién lo ve",
  "admin.settings.template_editor.money_email_addresses_and_phone":
    "El dinero, las direcciones de correo y los números de teléfono siempre son solo para el personal.",
  "admin.settings.template_editor.help": "Ayuda",
  "admin.settings.template_editor.optional_shown_beside_the_field":
    "Opcional. Se muestra junto al campo en el editor de registros.",
  "admin.settings.template_editor.required": "Obligatorio",
  "admin.settings.template_editor.can_repeat": "Se puede repetir",
  "admin.settings.template_editor.passed_down_to_lower_levels":
    "Se transmite a los niveles inferiores",
  "admin.settings.template_editor.longest_value_allowed_characters":
    "Longitud máxima permitida del valor (caracteres)",
  "admin.settings.template_editor.optional_leave_empty_for_the":
    "Opcional. Déjelo vacío para usar el límite habitual.",
  "admin.settings.template_editor.smallest_value_allowed": "Valor mínimo permitido",
  "admin.settings.template_editor.optional": "Opcional.",
  "admin.settings.template_editor.largest_value_allowed": "Valor máximo permitido",
  "admin.settings.template_editor.offer_as_a_sort_on":
    "Ofrecer para ordenar en la búsqueda pública",
  "admin.settings.template_editor.visitors_can_sort_search_results":
    "Los visitantes pueden ordenar los resultados por esta fecha, de la más antigua o de la más reciente.",
  "admin.settings.template_editor.visitors_can_sort_search_results_2":
    "Los visitantes pueden ordenar los resultados por este valor, de menor a mayor o de mayor a menor.",
  "admin.settings.template_editor.only_a_public_field_can":
    "Solo un campo público se puede ofrecer para ordenar.",
  "admin.settings.template_editor.choices": "Opciones",
  "admin.settings.template_editor.no_choices_yet": "Aún no hay opciones.",
  "admin.settings.template_editor.parts_of_the_group": "Partes del grupo",
  "admin.settings.template_editor.each_value_of_this_field":
    "Cada valor de este campo son estas partes llenadas en conjunto, como la dimensión, el valor y la unidad de una medida.",
  "admin.settings.template_editor.no_parts_yet": "Aún no hay partes.",
  "admin.settings.template_editor.one_per_line_what_is":
    "Una por línea: lo que se guarda | lo que se ve, por ejemplo, height | Altura.",
  "admin.settings.template_editor.screens_for_roles": "Pantallas para roles",
  "admin.settings.template_editor.a_simpler_record_form_for":
    "Un formulario de registro más sencillo para algunos roles, como voluntarios o digitalizadores: ven solo los campos enumerados aquí y aún pueden mostrar todos los campos. No es un permiso: cada guardado se revisa por completo, y los campos que no ven conservan sus valores. Un rol tiene como máximo una pantalla por plantilla, y quien tenga un rol que ninguna pantalla incluye ve el formulario completo.",
  "admin.settings.template_editor.no_screens": "No hay pantallas.",
  "admin.settings.template_editor.templates_of_organization_name":
    "Plantillas de {organizationName}",
  "admin.settings.template_editor.for_changes_to_templates": "Para cambios en las plantillas",
  "admin.settings.template_editor.use_1_to_64_lower_case":
    "Use de 1 a 64 letras minúsculas, dígitos, guiones y guiones bajos, comenzando por una letra.",
  "admin.settings.template_editor.description_fields_fields": "{description} {fields} campos.",
  "admin.settings.template_editor.there_is_no_template_with_that":
    "No hay ninguna plantilla con esa clave en {organizationName}. {link}",
  "admin.settings.template_editor.key_key_version_version": "Clave {key} · versión {version}",
  "admin.settings.template_editor.add_a_field": "Agregar un campo",
  "admin.settings.template_editor.leave_and_discard_my_changes": "Salir y descartar mis cambios",
  "admin.settings.template_editor.stay_on_this_template": "Seguir en esta plantilla",
  "admin.settings.template_editor.save_with_these_changes": "Guardar con estos cambios",
  "admin.settings.template_editor.this_change_shows_values_at_once":
    "Este cambio muestra valores de inmediato en {publishedRecords, plural, one {# registro publicado} other {# registros publicados}}.",
  "admin.settings.template_editor.field_index": "Campo {index}",
  "admin.settings.template_editor.use_1_to_64_lower_case_2":
    "Use de 1 a 64 letras minúsculas, dígitos y guiones bajos, comenzando por una letra.",
  "admin.settings.template_editor.move_up_name": "Mover arriba {name}",
  "admin.settings.template_editor.move_down_name": "Mover abajo {name}",
  "admin.settings.template_editor.remove_name": "Quitar {name}",
  "admin.settings.template_editor.staff_only": "Solo para el personal",
  "admin.settings.template_editor.public_once_published": "Público, una vez publicado",
  "admin.settings.template_editor.choice_index_stored_as": "Opción {index}: se guarda como",
  "admin.settings.template_editor.choice_index_shown_as": "Opción {index}: se muestra como",
  "admin.settings.template_editor.remove_choice_index": "Quitar la opción {index}",
  "admin.settings.template_editor.add_a_choice": "Agregar una opción",
  "admin.settings.template_editor.part_n_key": "Parte {n}: clave",
  "admin.settings.template_editor.part_n_name": "Parte {n}: nombre",
  "admin.settings.template_editor.part_n_kind": "Parte {n}: clase",
  "admin.settings.template_editor.part_n_required": "Parte {n}: obligatoria",
  "admin.settings.template_editor.optional_2": "Opcional",
  "admin.settings.template_editor.remove_part_n": "Quitar la parte {n}",
  "admin.settings.template_editor.part_n_choices": "Parte {n}: opciones",
  "admin.settings.template_editor.add_a_part": "Agregar una parte",
  "admin.settings.template_editor.screen_n": "Pantalla {n}",
  "admin.settings.template_editor.screen_n_name": "Pantalla {n}: nombre",
  "admin.settings.template_editor.remove_screen_n": "Quitar la pantalla {n}",
  "admin.settings.template_editor.roles_using_name": "Roles que usan {name}",
  "admin.settings.template_editor.fields_on_name": "Campos en {name}",
  "admin.settings.template_editor.field_value": "Campo {value}",
  "admin.settings.template_editor.add_a_screen": "Agregar una pantalla",
  "admin.settings.time_zone.loading": "Cargando…",
  "admin.settings.time_zone.time_zone": "Zona horaria",
  "admin.settings.time_zone.an_access_restriction_that_ends":
    "Una restricción de acceso que termina en una fecha termina cuando ese día comienza en esta zona horaria.",
  "admin.settings.time_zone.change_the_time_zone": "Cambiar la zona horaria",
  "admin.settings.time_zone.new_time_zone": "Nueva zona horaria",
  "admin.settings.time_zone.an_area_and_a_place":
    "Una región y un lugar, como America/Chicago, America/New_York o Europe/London, o bien UTC.",
  "admin.settings.time_zone.to_change_the_time_zone": "Para cambiar la zona horaria",
  "admin.settings.time_zone.type_a_time_zone_as_an":
    "Escriba una zona horaria como región y lugar, como America/Chicago o Europe/London, o bien UTC.",
  "admin.settings.time_zone.the_time_zone_is_already_time": "La zona horaria ya es {timeZone}.",
  "admin.settings.time_zone.for_organization_name_only": "Solo para {organizationName}.",
  "admin.settings.time_zone.the_time_zone_is_time_zone":
    "La zona horaria es {timeZone}, pero la base de datos ya no reconoce ese nombre, así que Oculus no puede saber qué día es allí. Hasta que se elija un nombre vigente abajo, no se pueden publicar registros ni mostrarlos en los sitios públicos.",
  "admin.settings.time_zone.the_time_zone_is_time_zone_2":
    "La zona horaria es {timeZone}. Hoy allí es {day}.",
  "admin.settings.time_zone.the_time_zone_is_now_changed": "Ahora la zona horaria es {changedTo}.",
  "admin.settings.time_zone.use_this_computer_s_time_zone":
    "Usar la zona horaria de esta computadora ({here})",
  "admin.settings.time_zone.change_the_time_zone_to_target": "¿Cambiar la zona horaria a {target}?",
  "admin.settings.time_zone.change_it": "Cambiarla",
  "admin.settings.time_zone.from_then_on_organization_name_s":
    "A partir de entonces, el día de {organizationName} comienza y termina en {target}. Un registro retenido hasta una fecha se hace público cuando ese día comienza allí, lo que puede ser algunas horas antes o después que ahora. Los registros ya públicos o retenidos se ajustan en la próxima comprobación diaria de las restricciones de acceso.",
  "admin.settings.updates.updates": "Actualizaciones",
  "admin.settings.updates.the_update_job_hasn_t":
    "La tarea de actualización aún no se ha ejecutado. Agréguela a las tareas programadas del alojamiento (cron), como indica deploy/siteground/README.md, y en menos de media hora aparecerá aquí su primera comprobación.",
  "admin.settings.updates.the_update_job_s_status":
    "No se puede leer el estado de la tarea de actualización. Revise ~/oculus-update.log en el servidor.",
  "admin.settings.updates.the_update_job_hasn_t_2":
    "La tarea de actualización no se ha ejecutado desde entonces, así que este sitio dejó de actualizarse solo. Compruebe en las tareas programadas del alojamiento (en SiteGround: Site Tools, Devs, Cron Jobs) que update.sh --when-due se ejecute cada 5 minutos, y lea ~/oculus-update.log en el servidor.",
  "admin.settings.updates.up_to_date_with_github": "Al día con GitHub.",
  "admin.settings.updates.updated_to_the_latest_version":
    "Se actualizó a la versión más reciente de GitHub en la última comprobación.",
  "admin.settings.updates.github_is_still_building_this":
    "GitHub aún está compilando esta versión. La tarea de actualización la instala sola cuando se publica la compilación (normalmente en unos minutos), o la compila en este servidor después de media hora. «Instalar actualización» la compila en este servidor de inmediato.",
  "admin.settings.updates.github_couldn_t_be_reached":
    "No se pudo conectar con GitHub en la última comprobación. La tarea lo intenta de nuevo en media hora.",
  "admin.settings.updates.the_version_on_github_doesn":
    "La versión de GitHub no es continuación de esta (se reescribió su historial), así que no se actualiza nada hasta que una persona lo revise. Vea ~/oculus-update.log en el servidor.",
  "admin.settings.updates.running": "En ejecución",
  "admin.settings.updates.available": "Disponible",
  "admin.settings.updates.nothing_newer_this_is_the":
    "nada más nuevo: esta es la versión más reciente",
  "admin.settings.updates.update": "Actualizar",
  "admin.settings.updates.check_for_updates_now": "Buscar actualizaciones ahora",
  "admin.settings.updates.checking_for_updates": "Buscando actualizaciones",
  "admin.settings.updates.only_system_managers_can_update":
    "Solo los administradores del sistema pueden actualizar Oculus.",
  "admin.settings.updates.loading": "Cargando…",
  "admin.settings.updates.the_change_is_made_oculus":
    "El cambio está hecho. Oculus se está reiniciando; esta página se volverá a conectar en un momento.",
  "admin.settings.updates.the_change_is_made_restart":
    "El cambio está hecho. Reinicie Oculus desde el panel de control de su alojamiento para terminar.",
  "admin.settings.updates.working": "Procesando…",
  "admin.settings.updates.that_step_failed": "Ese paso falló.",
  "admin.settings.updates.it_doesn_t_change_the":
    "No cambia la base de datos, así que después puede volver a esta versión.",
  "admin.settings.updates.cancel": "Cancelar",
  "admin.settings.updates.install": "Instalar…",
  "admin.settings.updates.remove_this_package": "Quitar este paquete",
  "admin.settings.updates.upload_an_update_package": "Subir un paquete de actualización",
  "admin.settings.updates.update_package_zip": "Paquete de actualización (.zip)",
  "admin.settings.updates.uploading": "Subiendo",
  "admin.settings.updates.upload_and_check": "Subir y comprobar",
  "admin.settings.updates.go_back": "Volver atrás…",
  "admin.settings.updates.the_last_update_changed_the":
    "La última actualización cambió la base de datos, así que la versión anterior no puede funcionar con ella. Para volver atrás, restaure la copia de seguridad hecha antes de esa actualización.",
  "admin.settings.updates.history": "Historial",
  "admin.settings.updates.when": "Cuándo",
  "admin.settings.updates.change": "Cambio",
  "admin.settings.updates.installed": "Se instaló",
  "admin.settings.updates.went_back_to": "Se volvió a",
  "admin.settings.updates.automatically": ", automáticamente",
  "admin.settings.updates.updates_from_github": "Actualizaciones desde GitHub",
  "admin.settings.updates.it_hasn_t_looked_yet": "Aún no ha buscado.",
  "admin.settings.updates.no_newer_release_is_available":
    "No hay disponible ninguna versión más nueva.",
  "admin.settings.updates.it_changes_the_database_so":
    "Cambia la base de datos, así que se instala con npm run release -- install en el servidor después de descargarla y comprobarla.",
  "admin.settings.updates.it_doesn_t_change_the_2": "No cambia la base de datos.",
  "admin.settings.updates.check_now": "Comprobar ahora",
  "admin.settings.updates.automatic_updates": "Actualizaciones automáticas",
  "admin.settings.updates.on": "activadas",
  "admin.settings.updates.off": "desactivadas",
  "admin.settings.updates.oculus_then_restarts_by_itself":
    "Luego Oculus se reinicia solo, así que es posible que se cierre la sesión del personal.",
  "admin.settings.updates.the_new_version_starts_the":
    "La versión nueva se inicia la próxima vez que se reinicie Oculus desde el panel de control de su alojamiento.",
  "admin.settings.updates.until": "Hasta",
  "admin.settings.updates.the_window_must_start_and":
    "El intervalo debe comenzar y terminar a horas distintas.",
  "admin.settings.updates.save": "Guardar",
  "admin.settings.updates.saving_asks_for_your_password":
    "Al guardar se le pedirá de nuevo la contraseña y un código.",
  "admin.settings.updates.this_server_is_running_running":
    "Este servidor está ejecutando {running}",
  "admin.settings.updates.commit_name": "(commit {name})",
  "admin.settings.updates.it_updates_itself_from_git_hub":
    "Se actualiza solo desde GitHub aproximadamente cada 30 minutos",
  "admin.settings.updates.following_name": "siguiendo {name}",
  "admin.settings.updates.last_checked_checked_at": "Última comprobación: {checkedAt}.",
  "admin.settings.updates.the_last_update_commit_name_failed":
    "La última actualización (commit {name}) falló, así que el sitio sigue en su versión. Los detalles están en ~/oculus-update.log en el servidor.",
  "admin.settings.updates.database_version_database": "versión de la base de datos {database}",
  "admin.settings.updates.website_version_version_what": "versión del sitio web {version}{what}",
  "admin.settings.updates.no_database_changes": "sin cambios en la base de datos",
  "admin.settings.updates.n_database_changes":
    "{databaseChanges, plural, one {# cambio en la base de datos} other {# cambios en la base de datos}}",
  "admin.settings.updates.running_commit_name": "{running} (commit {name})",
  "admin.settings.updates.latest_commit_name_with_changes":
    "{latest} (commit {name}), con {changes}",
  "admin.settings.updates.what_you_asked_at_requested_at":
    "{what}: usted lo pidió a las {requestedAt}. La tarea de actualización del servidor comienza en menos de 5 minutos e instala una versión más nueva, a menos que cambie la base de datos (la compila en este servidor si GitHub aún no publicó su compilación). Puede salir de esta página: el progreso se muestra aquí y verá un aviso cuando termine la próxima vez que inicie sesión.",
  "admin.settings.updates.starting": "Iniciando…",
  "admin.settings.updates.downloading_the_new_version_from_git":
    "Descargando la versión nueva de GitHub…",
  "admin.settings.updates.checking_the_package_s_signature_and":
    "Comprobando la firma y los archivos del paquete…",
  "admin.settings.updates.unpacking_the_new_version_beside_the":
    "Desempaquetando la versión nueva junto a la que está en ejecución…",
  "admin.settings.updates.backing_up_the_database":
    "Haciendo una copia de seguridad de la base de datos…",
  "admin.settings.updates.applying_the_new_version_s_database":
    "Aplicando los cambios de la versión nueva a la base de datos…",
  "admin.settings.updates.switching_to_the_new_version": "Cambiando a la versión nueva…",
  "admin.settings.updates.value_kb": "{value} KB",
  "admin.settings.updates.to_fixed_mb": "{toFixed} MB",
  "admin.settings.updates.a_development_build": "una compilación de desarrollo",
  "admin.settings.updates.oculus_running_version": "Oculus {runningVersion}",
  "admin.settings.updates.this_server_is_running_running_2":
    "Este servidor está ejecutando {running}.",
  "admin.settings.updates.oculus_version_is_available_installing_it":
    "Oculus {version} está disponible. Para instalarlo se necesita la carpeta de actualizaciones configurada abajo; en la versión de escritorio, cierre Oculus y actualice su carpeta como indica docs/DESKTOP.md.",
  "admin.settings.updates.updates_aren_t_set_up_on":
    "Las actualizaciones aún no están configuradas en este servidor. Defina {variables} en la configuración del servidor (como mínimo, la carpeta de actualizaciones y sus claves públicas de firma) y luego reinicie Oculus. La guía de implementación explica cada una.",
  "admin.settings.updates.that_file_is_larger_than_oculus":
    "Ese archivo es más grande de lo que Oculus acepta para un paquete de actualización.",
  "admin.settings.updates.oculus_restarts_by_itself_to_start":
    "Oculus se reinicia solo para iniciar la versión nueva.",
  "admin.settings.updates.then_restart_oculus_from_your_host":
    "Luego reinicie Oculus desde el panel de control de su alojamiento para iniciar la versión nueva.",
  "admin.settings.updates.this_server_is_running_running_install":
    "Este servidor está ejecutando {running}. Instale una versión más nueva desde un paquete de actualización firmado.",
  "admin.settings.updates.oculus_isn_t_running_from_its":
    "Oculus no se está ejecutando desde su carpeta de actualizaciones, así que una actualización no podría iniciarse tras un reinicio. Defina el comando de inicio del alojamiento como: {name}",
  "admin.settings.updates.ready_to_install_oculus_version": "Listo para instalar: Oculus {version}",
  "admin.settings.updates.checked_and_signed_by_key_name":
    "Comprobado y firmado con la clave {name}. Compilado: {builtAt}; {files, number} archivos, {bytes}.",
  "admin.settings.updates.it_changes_the_database_n_changes":
    "Cambia la base de datos ({newMigrations, plural, one {# cambio} other {# cambios}}). Primero se hace una copia de seguridad de la base de datos; después, volver atrás implica restaurar esa copia.",
  "admin.settings.updates.it_changes_the_database_n_changes_2":
    "Cambia la base de datos ({newMigrations, plural, one {# cambio} other {# cambios}}), y las copias de seguridad previas a las actualizaciones están desactivadas en este servidor.",
  "admin.settings.updates.npm_run_release_install": "npm run release -- install",
  "admin.settings.updates.this_server_isn_t_set_up":
    "Este servidor no está configurado para cambiar su base de datos desde aquí, así que se rechazará la instalación. Instale este paquete en el servidor con {name}, o defina OCULUS_UPDATE_MIGRATE_DATABASE_URL y OCULUS_UPDATE_WRITER_ROLE.",
  "admin.settings.updates.install_oculus_version_now": "¿Instalar Oculus {version} ahora?",
  "admin.settings.updates.staff_may_be_signed_out_while":
    "Es posible que se cierre la sesión del personal mientras se reinicia. {restartText}",
  "admin.settings.updates.install_oculus_version": "Instalar Oculus {version}",
  "admin.settings.updates.zip": "zip",
  "admin.settings.updates.npm_run_release_pack": "npm run release -- pack",
  "admin.settings.updates.a_name_made_with_name2_and":
    "Un {name} creado con {name2} y firmado con su clave de firma. Oculus rechaza cualquier otra cosa.",
  "admin.settings.updates.go_back_to_oculus_version": "Volver a Oculus {version}",
  "admin.settings.updates.go_back_to_oculus_version_now": "¿Volver a Oculus {version} ahora?",
  "admin.settings.updates.go_back_to_version": "Volver a {version}",
  "admin.settings.updates.from_from": "(desde {from})",
  "admin.settings.updates.updates_aren_t_set_up_on_2":
    "Las actualizaciones no están configuradas en este servidor.",
  "admin.settings.updates.this_is_a_development_build_which":
    "Esta es una compilación de desarrollo, que no tiene una versión con la que comparar.",
  "admin.settings.updates.git_hub_couldn_t_be_reached": "No se pudo conectar con GitHub.",
  "admin.settings.updates.git_hub_didn_t_answer_as": "GitHub no respondió como se esperaba.",
  "admin.settings.updates.git_hub_asked_oculus_to_wait":
    "GitHub pidió a Oculus que espere. Lo intentará de nuevo más tarde.",
  "admin.settings.updates.git_hub_has_no_such_repository": "GitHub no tiene ese repositorio.",
  "admin.settings.updates.git_hub_didn_t_answer_in": "GitHub no respondió a tiempo.",
  "admin.settings.updates.the_newest_release_doesn_t_carry":
    "La versión más reciente no incluye un paquete firmado.",
  "admin.settings.updates.the_newest_release_isn_t_signed":
    "La versión más reciente no está firmada con una clave en la que este servidor confíe.",
  "admin.settings.updates.the_newest_release_s_signature_isn":
    "La firma de la versión más reciente no es válida.",
  "admin.settings.updates.the_newest_release_s_signed_manifest":
    "El manifiesto firmado de la versión más reciente corresponde a otra versión.",
  "admin.settings.updates.the_newest_release_is_larger_than":
    "La versión más reciente es más grande de lo que Oculus acepta.",
  "admin.settings.updates.git_hub_pointed_oculus_outside_git":
    "GitHub dirigió a Oculus fuera de GitHub, así que se detuvo.",
  "admin.settings.updates.git_hub_s_name_led_to":
    "El nombre de GitHub llevó a una dirección que no es pública, así que Oculus se detuvo.",
  "admin.settings.updates.it_last_looked_last_checked_at":
    "La última búsqueda fue el {lastCheckedAt}.",
  "admin.settings.updates.oculus_what_looks_for_newer_releases":
    "Oculus {what}busca versiones más nuevas de {name} aproximadamente cada {intervalHours, plural, one {# hora} other {# horas}}, y ofrece una solo cuando está firmada con una clave en la que este servidor confía. {what2}",
  "admin.settings.updates.the_last_check_failed_last_error":
    "La última comprobación falló ({lastError}).",
  "admin.settings.updates.oculus_version": "Oculus {version}",
  "admin.settings.updates.name_is_available_built_built_at":
    "{name} está disponible, compilado: {builtAt}. {what}",
  "admin.settings.updates.download_and_check_version": "Descargar y comprobar {version}",
  "admin.settings.updates.automatic_updates_are_name_when_on":
    "Las actualizaciones automáticas están {name}. Cuando están activadas, una versión nueva que no cambie la base de datos se descarga, se comprueba y se instala en las horas que usted elija. {what} Una versión que cambie la base de datos nunca se instala automáticamente: se descarga y se comprueba, y espera a {name2} en el servidor.",
  "admin.settings.updates.installed_oculus_version": "se instaló Oculus {version}.",
  "admin.settings.updates.downloaded_and_checked_oculus_version_which":
    "se descargó y comprobó Oculus {version}, que espera el comando en el servidor.",
  "admin.settings.updates.an_update_to_oculus_version_failed":
    "falló una actualización a Oculus {version}{what}",
  "admin.settings.updates.last_automatic_step_at_what": "Último paso automático, {at}: {what}",
  "admin.settings.updates.install_updates_automatically":
    "Instalar actualizaciones automáticamente",
  "admin.settings.updates.from_time_zone": "Desde ({timeZone})",
  "admin.settings.updates_card.a_new_version_is_ready": "Hay una versión nueva lista",
  "admin.settings.updates_card.installing": "Instalando…",
  "admin.settings.updates_card.install_update": "Instalar actualización",
  "admin.settings.updates_card.install_asks_whether_to_back":
    "«Instalar» pregunta primero si desea hacer una copia de seguridad de la base de datos y luego instala. El sitio sigue en línea mientras tanto.",
  "admin.settings.updates_card.install_asks_whether_to_back_2":
    "«Instalar» pregunta primero si desea hacer una copia de seguridad de la base de datos y luego pide la contraseña del propietario de la base de datos. El sitio sigue en línea mientras tanto.",
  "admin.settings.updates_card.see_what_s_new": "Ver las novedades",
  "admin.settings.updates_card.what_this_update_brings": "Lo que trae esta actualización",
  "admin.settings.updates_card.close": "Cerrar",
  "admin.settings.updates_card.no_database_changes": " · sin cambios en la base de datos",
  "admin.settings.updates_card.the_changes": "Los cambios",
  "admin.settings.updates_card.back_up_the_database_first":
    "¿Hacer primero una copia de seguridad de la base de datos?",
  "admin.settings.updates_card.yes_back_up_first": "Sí, hacer primero la copia",
  "admin.settings.updates_card.no_install_without_a_backup": "No, instalar sin copia de seguridad.",
  "admin.settings.updates_card.this_update_changes_the_database":
    "Esta actualización cambia la base de datos, así que hágalo solo si acaba de hacer una copia de seguridad con su proveedor de alojamiento.",
  "admin.settings.updates_card.this_update_doesn_t_change":
    "Esta actualización no cambia la base de datos.",
  "admin.settings.updates_card.i_made_a_backup_with":
    "Acabo de hacer una copia de seguridad con mi proveedor de alojamiento (SiteGround: Site Tools › Security › Backups › Create).",
  "admin.settings.updates_card.cancel": "Cancelar",
  "admin.settings.updates_card.continue": "Continuar",
  "admin.settings.updates_card.n_improvements_and_fixes":
    "{count, plural, one {# mejora o corrección} other {# mejoras y correcciones}}",
  "admin.settings.updates_card.no_database_changes_2": "sin cambios en la base de datos",
  "admin.settings.updates_card.includes_n_database_changes":
    "incluye {migrations, plural, one {# cambio en la base de datos} other {# cambios en la base de datos}}",
  "admin.settings.updates_card.checked_checked_at": "comprobado: {checkedAt}",
  "admin.settings.updates_card.commit_name": "Commit {name}",
  "admin.settings.updates_card.version_version_commit_name": "Versión {version} (commit {name})",
  "admin.settings.updates_card.n_database_changes":
    "{databaseChanges, plural, one {# cambio en la base de datos} other {# cambios en la base de datos}}",
  "admin.settings.updates_card.version_version_commit_name_n_improvements":
    "Versión {version} (commit {name}) · {count, plural, one {# mejora o corrección} other {# mejoras y correcciones}}{what}",
  "admin.settings.updates_card.and_more_more_too_many_to":
    "Y {more} más, demasiados para enumerarlos aquí.",
  "admin.settings.updates_card.name_recommended_oculus_saves_a_copy":
    "{name} (recomendado). Oculus guarda una copia de la base de datos en la carpeta de copias de seguridad del servidor antes de cambiar nada; si no se puede hacer la copia, no se cambia nada.",
  "admin.settings.updates_database.the_update_job_has_started":
    "La tarea de actualización comenzó y está lista para recibir la contraseña del propietario. Esta página se actualiza sola.",
  "admin.settings.updates_database.update_progress": "Progreso de la actualización",
  "admin.settings.updates_database.updating": "Actualizando…",
  "admin.settings.updates_database.next": "Siguiente",
  "admin.settings.updates_database.you_can_leave_this_page":
    "Puede salir de esta página: la actualización continúa, y verá cómo resultó aquí y en un aviso la próxima vez que inicie sesión. Si un paso falla, el sitio se queda en su versión actual.",
  "admin.settings.updates_database.installing": "instalando",
  "admin.settings.updates_database.no_backup_had_been_made":
    "Oculus no había hecho ninguna copia de seguridad.",
  "admin.settings.updates_database.some_of_the_changes_may":
    "Es posible que algunos de los cambios ya estén en la base de datos: antes de intentarlo de nuevo, pida ayuda o restaure esa copia de seguridad. ",
  "admin.settings.updates_database.the_server_holds_the_owner":
    "El servidor mantiene la contraseña del propietario en memoria (nunca en disco) hasta que comience la tarea de actualización, como máximo 5 minutos después de que usted la pidió, y luego la olvida. Puede salir de esta página: el progreso se muestra aquí y verá un aviso cuando termine la próxima vez que inicie sesión.",
  "admin.settings.updates_database.the_update_job_refused_the":
    "La tarea de actualización rechazó el nombre de usuario del propietario: ese usuario de la base de datos no es propietario de las tablas de Oculus. No se cambió nada. Vuelva a pedirlo con el nombre de usuario del propietario.",
  "admin.settings.updates_database.too_many_wrong_passwords_the":
    "Demasiadas contraseñas incorrectas: se retiró la instalación. No se cambió nada.",
  "admin.settings.updates_database.the_database_refused_the_owner":
    "La base de datos rechazó la contraseña del propietario, así que no se cambió nada. Vuelva a pedirlo con la contraseña correcta.",
  "admin.settings.updates_database.the_update_job_didn_t":
    "La tarea de actualización no comenzó en los 30 minutos siguientes a la solicitud, así que se olvidó la contraseña y no se cambió nada. Revise las tareas programadas del alojamiento (cron) y vuelva a pedirlo.",
  "admin.settings.updates_database.withdraw_their_request": "Retirar su solicitud",
  "admin.settings.updates_database.update": "Actualizar…",
  "admin.settings.updates_database.update_with_the_database_changes":
    "Actualizar con los cambios en la base de datos",
  "admin.settings.updates_database.oculus_doesn_t_back_up":
    "Oculus no hace antes una copia de seguridad, según su elección (usted confirmó la copia de su proveedor de alojamiento). Aplica los cambios como propietario de la base de datos y cambia a la versión nueva.",
  "admin.settings.updates_database.oculus_backs_up_the_database":
    "Oculus hace primero una copia de seguridad de la base de datos, luego aplica los cambios como propietario de la base de datos y cambia a la versión nueva.",
  "admin.settings.updates_database.the_database_owner_s_user":
    "Nombre de usuario del propietario de la base de datos",
  "admin.settings.updates_database.the_postgresql_user_that_ran":
    "El usuario de PostgreSQL que ejecutó la instalación de Oculus (en SiteGround, el que creó en Site Tools > Site > PostgreSQL), no el usuario de base de datos propio del sitio.",
  "admin.settings.updates_database.the_database_owner_s_password":
    "Contraseña del propietario de la base de datos",
  "admin.settings.updates_database.update_2": "Actualizar",
  "admin.settings.updates_database.cancel": "Cancelar",
  "admin.settings.updates_database.the_update_job_has_the":
    "La tarea de actualización tiene la contraseña y está instalando. Esta página se actualiza sola.",
  "admin.settings.updates_database.the_database_refused_that_password":
    "La base de datos rechazó esa contraseña. Escriba de nuevo la contraseña del propietario.",
  "admin.settings.updates_database.the_owner_s_password_again":
    "La contraseña del propietario otra vez",
  "admin.settings.updates_database.send": "Enviar",
  "admin.settings.updates_database.withdraw": "Retirar",
  "admin.settings.updates_database.this_server_couldn_t_hold":
    "Este servidor no pudo retener la contraseña para la tarea de actualización, así que mantenga abierta esta página hasta que la tarea la tome (la tarea comienza en menos de 5 minutos); entonces se olvida la contraseña y puede salir.",
  "admin.settings.updates_database.waiting_for_the_server_s":
    "Esperando a que comience la tarea de actualización del servidor. La contraseña se entrega al servidor, que la mantiene en memoria hasta que la tarea la tome.",
  "admin.settings.updates_database.password_goes_to_job":
    "La contraseña del propietario se entrega a la tarea de actualización del servidor (comienza en menos de 5 minutos), se mantiene solo en memoria hasta entonces y nunca se guarda, a menos que usted elija recordarla abajo. No necesita mantener abierta esta página.",
  "admin.settings.updates_database.uses_saved_sign_in":
    "Usa el inicio de sesión del propietario de la base de datos guardado en este servidor (usuario {owner}), así que no tiene que escribirlo. No necesita mantener abierta esta página.",
  "admin.settings.updates_database.remember_sign_in":
    "Recordar el inicio de sesión del propietario en este servidor, para que las próximas actualizaciones de la base de datos se instalen sin escribirlo",
  "admin.settings.updates_database.remember_risk":
    "Se guarda cifrado con la clave secreta del servidor, nunca en la base de datos. Quien logre acceder a los archivos de su cuenta de alojamiento podría abrirlo y tomar el control total de la base de datos. Puede olvidarlo en cualquier momento en esta pestaña.",
  "admin.settings.updates_database.asked_with_saved":
    "La tarea de actualización lo instalará con el inicio de sesión guardado (comienza en menos de 5 minutos, o de inmediato si el alojamiento lo permite). Esta página se actualiza sola.",
  "admin.settings.updates_database.asked_waiting":
    "Pedido: {at}; la tarea de actualización lo toma en unos 5 minutos. La solicitud vence el {expires} si la tarea no la ha tomado para entonces. Esta página se actualiza sola.",
  "admin.settings.updates_database.asked_lapsed":
    "La instalación pedida el {at} venció el {expires} antes de que la tarea de actualización la tomara, así que no se cambió nada. Instálela de nuevo cuando quiera.",
  "admin.settings.updates_database.saved_refused":
    "El {when}, la tarea de actualización no pudo usar el inicio de sesión guardado del propietario (se olvidó, cambió la clave secreta del servidor, la base de datos lo rechazó o no se pudo conectar con ella; el registro de actualización del servidor indica cuál), así que no se cambió nada. Instale de nuevo para escribir la contraseña del propietario, o vuelva a guardar primero el inicio de sesión.",
  "admin.settings.updates_database.saved_sign_in_gone":
    "El inicio de sesión guardado del propietario ya no está o no se puede abrir. Escriba la contraseña del propietario, o guárdela de nuevo.",
  "admin.settings.updates_database.database_unreachable":
    "No se pudo conectar con la base de datos para comprobar la contraseña del propietario. Intente de nuevo en un minuto.",
  "admin.settings.updates_database.saved_sign_in_title":
    "Inicio de sesión guardado del propietario de la base de datos",
  "admin.settings.updates_database.not_saved":
    "No guardado: las actualizaciones de la base de datos piden la contraseña del propietario cada vez. Puede guardarlo para que no la pidan.",
  "admin.settings.updates_database.save_sign_in_open":
    "Guardar el inicio de sesión del propietario…",
  "admin.settings.updates_database.save_explained":
    "Oculus comprueba primero el nombre de usuario y la contraseña en la base de datos, y los guarda solo si pertenecen al propietario de las tablas de Oculus. Las próximas actualizaciones de la base de datos se instalan sin pedirlos.",
  "admin.settings.updates_database.save_sign_in": "Guardar",
  "admin.settings.updates_database.saved_since":
    "El inicio de sesión del propietario de la base de datos (usuario {owner}) está guardado en este servidor desde el {when}, así que las actualizaciones de la base de datos se instalan sin escribirlo.",
  "admin.settings.updates_database.saved_does_not_open":
    "Hay un inicio de sesión guardado para el usuario {owner}, pero este servidor no puede abrirlo (cambió su clave secreta). Olvídelo y guárdelo de nuevo.",
  "admin.settings.updates_database.forget_sign_in": "Olvidar el inicio de sesión guardado",
  "admin.settings.updates_database.forget_confirm":
    "¿Olvidarlo? Las próximas actualizaciones de la base de datos volverán a pedir la contraseña del propietario.",
  "admin.settings.updates_database.forget_yes": "Olvidarlo",
  "admin.settings.updates_database.save_locked":
    "Demasiadas contraseñas de propietario incorrectas: para guardar hay que esperar una hora. Compruebe la contraseña del propietario en la configuración de la base de datos de su alojamiento.",
  "admin.settings.updates_database.asked_again":
    "Se le pedirá de nuevo su propia contraseña y un código.",
  "admin.settings.updates_database.building_the_new_version": "compilando la versión nueva",
  "admin.settings.updates_database.backing_up_the_database":
    "haciendo la copia de seguridad de la base de datos",
  "admin.settings.updates_database.applying_the_database_changes":
    "aplicando los cambios a la base de datos",
  "admin.settings.updates_database.giving_the_site_s_database_user":
    "dando al usuario de base de datos del sitio sus permisos sobre las tablas nuevas",
  "admin.settings.updates_database.copying_the_admin_s_files_into":
    "copiando los archivos de la administración en la carpeta web",
  "admin.settings.updates_database.switching_to_the_new_version": "cambiando a la versión nueva",
  "admin.settings.updates_database.the_update_job_is_ready_for":
    "La tarea de actualización está lista para la contraseña del propietario.",
  "admin.settings.updates_database.building_the_new_version_2": "Compilando la versión nueva…",
  "admin.settings.updates_database.backing_up_the_database_2":
    "Haciendo la copia de seguridad de la base de datos…",
  "admin.settings.updates_database.applying_the_database_changes_2":
    "Aplicando los cambios a la base de datos…",
  "admin.settings.updates_database.switching_to_the_new_version_2": "Cambiando a la versión nueva…",
  "admin.settings.updates_database.value_h_value2_min": "{value} h {value2} min",
  "admin.settings.updates_database.value_min_sec_s": "{value} min {sec} s",
  "admin.settings.updates_database.getting_the_new_version_ready": "Preparando la versión nueva",
  "admin.settings.updates_database.backing_up_the_database_3":
    "Haciendo la copia de seguridad de la base de datos",
  "admin.settings.updates_database.applying_the_database_changes_3":
    "Aplicando los cambios a la base de datos",
  "admin.settings.updates_database.giving_the_site_s_database_user_2":
    "Dando sus permisos al usuario de base de datos del sitio",
  "admin.settings.updates_database.copying_the_admin_s_files_into_2":
    "Copiando los archivos de la administración en su lugar",
  "admin.settings.updates_database.switching_to_the_new_version_3": "Cambiando a la versión nueva",
  "admin.settings.updates_database.commit_name": "commit {name}",
  "admin.settings.updates_database.version_version_commit_name":
    "versión {version} (commit {name})",
  "admin.settings.updates_database.installing_target": "Instalando {target}",
  "admin.settings.updates_database.started_started_now_ago": "Iniciada: {started}, hace {now}",
  "admin.settings.updates_database.done_what": "Listo{what}",
  "admin.settings.updates_database.working_what": "En curso… {what}",
  "admin.settings.updates_database.no_sign_of_life_from_the":
    "La tarea de actualización no da señales de vida desde hace {now}: es posible que se haya detenido. Si nada cambia en unos minutos, revise ~/oculus-update.log en el servidor.",
  "admin.settings.updates_database.it_took_at": "(tardó {at})",
  "admin.settings.updates_database.the_update": "La actualización",
  "admin.settings.updates_database.the_database_update": "La actualización de la base de datos",
  "admin.settings.updates_database.to_version_version": "a la versión {version}",
  "admin.settings.updates_database.what_what2_commit_commit_was_installed":
    "{what}{what2} (commit {commit}) se instaló: {at}{took}.",
  "admin.settings.updates_database.the_backup_made_first_is_name":
    "La copia de seguridad hecha antes es {name}.",
  "admin.settings.updates_database.what_commit_commit_stopped_at_at":
    "{what} (commit {commit}) se detuvo ({at}) mientras estaba {step}, así que el sitio se queda en su versión.",
  "admin.settings.updates_database.the_database_was_backed_up_first":
    "Antes se hizo una copia de seguridad de la base de datos, en {name}.",
  "admin.settings.updates_database.what_the_details_are_in_oculus":
    "{what}Los detalles están en ~/oculus-update.log en el servidor.",
  "admin.settings.updates_database.nobody_sent_the_owner_s_password":
    "Nadie envió a tiempo la contraseña del propietario, así que se retiró la instalación solicitada ({at}). No cambió nada.",
  "admin.settings.updates_database.the_install_was_withdrawn_at_at":
    "La instalación se retiró ({at}) tras demasiadas contraseñas incorrectas (o porque la configuración del servidor no nombra ningún usuario de base de datos). No cambió nada.",
  "admin.settings.updates_database.the_install_was_withdrawn_at_at_2":
    "La instalación se retiró ({at}). No cambió nada.",
  "admin.settings.updates_database.the_database_was_backed_up_first_2":
    "antes se hizo una copia de seguridad de la base de datos, en {backup}",
  "admin.settings.updates_database.the_install_of_commit_commit_stopped":
    "La instalación del commit {commit} se detuvo sin terminar (última señal: {at}{what}). Los detalles están en ~/oculus-update.log en el servidor.",
  "admin.settings.updates_database.the_server_stopped_holding_the_owner":
    "El servidor dejó de guardar la contraseña del propietario ({at}) antes de que la tarea de actualización la tomara, así que no cambió nada. Vuelva a solicitarlo.",
  "admin.settings.updates_database.that_database_user_doesn_t_own":
    "Ese usuario de base de datos no es propietario de las tablas de Oculus. Indique el nombre de usuario del propietario (el que ejecutó la instalación inicial) y su contraseña.",
  "admin.settings.updates_database.too_many_wrong_passwords_the_install":
    "Demasiadas contraseñas incorrectas: se retiró la instalación. Vuelva a solicitarla cuando tenga la contraseña del propietario.",
  "admin.settings.updates_database.the_install_request_is_no_longer":
    "La solicitud de instalación ya no está en espera (venció a los 30 minutos, o alguien la retiró o la reemplazó). Vuelva a solicitarla.",
  "admin.settings.updates_database.that_update_isn_t_the_one":
    "Esa actualización ya no es la que está en espera. Vuelva a cargar la página y revise de nuevo.",
  "admin.settings.updates_database.for_installing_a_database_update":
    "Para instalar una actualización de la base de datos",
  "admin.settings.updates_database.n_changes":
    "{migrations, plural, one {# cambio} other {# cambios}}",
  "admin.settings.updates_database.this_update_changes_the_database_changes":
    "Esta actualización modifica la base de datos ({changes}), así que necesita la contraseña del propietario de la base de datos. También puede instalarla por SSH con {name}.",
  "admin.settings.updates_database.version_version": "versión {version}",
  "admin.settings.updates_database.a_newer_version_what_commit_name":
    "Una versión más nueva ({what}commit {name}) modifica la base de datos ({changes}), así que espera por usted. Actualícela aquí con la contraseña del propietario de la base de datos, o por SSH con {name2}.",
  "admin.settings.updates_database.another_system_manager_asked_for_this":
    "Otro administrador del sistema solicitó esta instalación ({at}); espera su contraseña hasta: {expiresAt}.",
  "admin.settings.updates_database.what_if_anything_fails_the_site":
    "{what} Si algo falla, el sitio se queda en su versión. {what2} {what3}",
  "admin.settings.updates_database.i_made_a_backup_with_my":
    "Acabo de hacer una copia de seguridad con mi proveedor de alojamiento (SiteGround: Site Tools > Security > Backups > Create). Solo se necesita cuando Oculus no puede hacer él mismo la copia de la base de datos; sin ella, la actualización se detiene antes de cambiar nada.",
  "admin.settings.updates_database.for_saving_the_database_owner_s":
    "Para guardar el acceso del propietario de la base de datos",
  "admin.settings.updates_database.seconds": "{sec} s",
  "admin.shares.shared_with_site.title": "Título",
  "admin.shares.shared_with_site.kind": "Tipo",
  "admin.shares.shared_with_site.from": "De",
  "admin.shares.shared_with_site.offered": "Ofrecido",
  "admin.shares.shared_with_site.actions": "Acciones",
  "admin.shares.shared_with_site.its_home_site_doesn_t":
    "Su sitio de origen no lo muestra públicamente ahora, así que este sitio tampoco. Aun así puede quitarlo.",
  "admin.shares.shared_with_site.not_shown": "No se muestra",
  "admin.shares.shared_with_site.load_the_list_again": "Volver a cargar la lista",
  "admin.shares.shared_with_site.loading_the_items_shared_with":
    "Cargando los objetos compartidos con este sitio…",
  "admin.shares.shared_with_site.waiting_for_your_answer": "En espera de su respuesta",
  "admin.shares.shared_with_site.no_offers_are_waiting": "No hay ofrecimientos en espera.",
  "admin.shares.shared_with_site.an_accepted_item_shows_on":
    "Un objeto aceptado muestra en este sitio lo que muestra su sitio de origen, ahora y en adelante: un cambio o un archivo que el sitio de origen agregue después también aparece aquí, sin volver a preguntar.",
  "admin.shares.shared_with_site.shared_with_this_site": "Compartido con este sitio",
  "admin.shares.shared_with_site.nothing_is_shared_with_this":
    "Todavía no se ha compartido nada con este sitio.",
  "admin.shares.shared_with_site.only_people_who_can_see":
    "Solo las personas que pueden ver todo el catálogo de este sitio ven los objetos compartidos con él.",
  "admin.shares.shared_with_site.remove_this_item_from_the": "¿Quitar este objeto del sitio?",
  "admin.shares.shared_with_site.back_to_shared_items": "Volver a los objetos compartidos",
  "admin.shares.shared_with_site.loading_the_shared_item": "Cargando el objeto compartido…",
  "admin.shares.shared_with_site.shared_item_not_found": "No se encontró el objeto compartido",
  "admin.shares.shared_with_site.there_is_no_such_shared":
    "Ese objeto compartido no existe, o ya no está compartido con este sitio.",
  "admin.shares.shared_with_site.read_only_this_is_what":
    "Solo lectura: esto es lo que muestran las páginas públicas de su sitio de origen. Solo el sitio de origen puede cambiarlo.",
  "admin.shares.shared_with_site.its_public_pages_show_no":
    "Sus páginas públicas no muestran otros campos.",
  "admin.shares.shared_with_site.that_offer_isn_t_open_any":
    "Ese ofrecimiento ya no está abierto: es posible que su sitio de origen lo haya retirado.",
  "admin.shares.shared_with_site.that_item_isn_t_shared_with":
    "Ese objeto ya no está compartido con este sitio: es posible que su sitio de origen lo haya retirado.",
  "admin.shares.shared_with_site.that_share_had_already_ended":
    "Ese recurso compartido ya había terminado.",
  "admin.shares.shared_with_site.accepted_the_item_is_now_listed":
    "Aceptado. El objeto aparece ahora en Compartido con este sitio.",
  "admin.shares.shared_with_site.declined_the_other_site_sees_that":
    "Rechazado. El otro sitio ve que usted dijo que no.",
  "admin.shares.shared_with_site.removed_this_site_no_longer_shows":
    "Quitado. Este sitio ya no muestra el objeto.",
  "admin.shares.shared_with_site.withdrawn": "Retirado.",
  "admin.shares.shared_with_site.the_list_couldn_t_be_loaded":
    "No se pudo cargar la lista. {problem}",
  "admin.shares.shared_with_site.to_be_offered_items_give_the":
    "Para que le ofrezcan objetos, dé al otro sitio el ID de este sitio, {siteId}, y el ID de esta organización, {organizationId}.",
  "admin.shares.shared_with_site.offers_waiting_for_an_answer":
    "Ofrecimientos en espera de respuesta",
  "admin.shares.shared_with_site.accept_share": "Aceptar {share}",
  "admin.shares.shared_with_site.decline_share": "Rechazar {share}",
  "admin.shares.shared_with_site.items_shared_with_this_site": "Objetos compartidos con este sitio",
  "admin.shares.shared_with_site.remove_the_hidden_item_offered_offered":
    "Quitar el objeto oculto ofrecido {offeredAt} (recurso compartido {id})",
  "admin.shares.shared_with_site.remove_title": "Quitar {title}",
  "admin.shares.shared_with_site.shared_items": "objetos compartidos",
  "admin.shares.shared_with_site.items_other_sites_have_shared_with":
    "Objetos que otros sitios han compartido con {siteName}. Siguen siendo de su sitio de origen: usted ve lo que muestran sus páginas públicas, en solo lectura.",
  "admin.shares.shared_with_site.remove": "Quitar",
  "admin.shares.shared_with_site.what_stops_showing_here_its_home":
    "{what} deja de mostrarse aquí. Su sitio de origen lo conserva; para volver a mostrarlo, tendrían que ofrecerlo de nuevo.",
  "admin.shares.shared_with_site.the_item_couldn_t_be_loaded":
    "No se pudo cargar el objeto. {problem}",
  "admin.shares.shared_with_site.kind_shared_by_item": "{kind} compartido por {item}.",
  "admin.shares.sharing_panel.sharing_with_other_sites": "Compartir con otros sitios",
  "admin.shares.sharing_panel.another_site_of_this_organization":
    "Otro sitio, de esta organización o de otra, puede mostrar este registro en solo lectura una vez que su administrador acepte. Solo ve lo que muestra el sitio público: nunca los campos solo para el personal, las notas ni el historial.",
  "admin.shares.sharing_panel.stop_sharing_with_that_site": "¿Dejar de compartir con ese sitio?",
  "admin.shares.sharing_panel.loading_the_sites_it_is":
    "Cargando los sitios con los que se comparte…",
  "admin.shares.sharing_panel.it_isn_t_offered_or":
    "No se ha ofrecido ni compartido con ningún otro sitio.",
  "admin.shares.sharing_panel.none_of_the_shares_shown":
    "Ninguno de los recursos compartidos mostrados hasta ahora está abierto. Muestre más para ver los anteriores.",
  "admin.shares.sharing_panel.sites_it_is_offered_or":
    "Sitios a los que se ofrece o con los que se comparte",
  "admin.shares.sharing_panel.shown_so_far": " mostrados hasta ahora",
  "admin.shares.sharing_panel.offer_to_another_site": "Ofrecer a otro sitio",
  "admin.shares.sharing_panel.ask_the_other_site_s":
    "Pida al administrador del otro sitio su ID de sitio y su ID de organización. Ambos aparecen en la página «Compartido con este sitio» de su sitio.",
  "admin.shares.sharing_panel.organization_id": "ID de la organización",
  "admin.shares.sharing_panel.site_id": "ID del sitio",
  "admin.shares.sharing_panel.offer_this_record": "Ofrecer este registro",
  "admin.shares.sharing_panel.only_a_published_record_can":
    "Solo un registro publicado se puede ofrecer a otro sitio.",
  "admin.shares.sharing_panel.there_is_no_such_site_under":
    "No existe ese sitio en esa organización, o es el propio sitio de este registro. Verifique ambos ID con el administrador del otro sitio.",
  "admin.shares.sharing_panel.this_record_is_already_offered_or":
    "Este registro ya está ofrecido a ese sitio o compartido con él.",
  "admin.shares.sharing_panel.only_a_published_record_can_be":
    "Solo se puede ofrecer un registro publicado. Publíquelo primero.",
  "admin.shares.sharing_panel.that_site_already_has_100_offers":
    "Ese sitio ya tiene 100 ofrecimientos de su organización en espera de respuesta. Pida a su administrador que responda algunos, o retire algunos desde sus registros.",
  "admin.shares.sharing_panel.that_site_declined_this_record_in":
    "Ese sitio rechazó este registro en los últimos 30 días. Podrá ofrecerlo de nuevo después.",
  "admin.shares.sharing_panel.a_site_of_this_organization_site":
    "Un sitio de esta organización (ID de sitio {targetSiteId})",
  "admin.shares.sharing_panel.a_site_of_another_organization_site":
    "Un sitio de otra organización (ID de sitio {targetSiteId}, ID de organización {targetOrganizationId})",
  "admin.shares.sharing_panel.paste_the_organization_id_the_other":
    "Pegue el ID de organización que le dio el administrador del otro sitio.",
  "admin.shares.sharing_panel.paste_the_site_id_the_other":
    "Pegue el ID de sitio que le dio el administrador del otro sitio.",
  "admin.shares.sharing_panel.offered_the_other_site_s_manager":
    "Ofrecido. El administrador del otro sitio ya puede aceptarlo o rechazarlo.",
  "admin.shares.sharing_panel.withdrawn_that_site_no_longer_shows":
    "Retirado. Ese sitio ya no muestra este registro.",
  "admin.shares.sharing_panel.that_share_had_already_ended":
    "Ese recurso compartido ya había terminado.",
  "admin.shares.sharing_panel.withdraw": "Retirar",
  "admin.shares.sharing_panel.what_stops_showing_this_record_at":
    "{what} deja de mostrar este registro de inmediato. Para volver a compartirlo, ofrézcalo de nuevo.",
  "admin.shares.sharing_panel.the_sharing_list_couldn_t_be":
    "No se pudo cargar la lista de sitios con los que se comparte. {problem}",
  "admin.shares.sharing_panel.state_offered_offered_at": "{state} · ofrecido {offeredAt}",
  "admin.shares.sharing_panel.withdraw_from_share": "Retirar de {share}",
  "admin.shares.sharing_panel.earlier_shares_ended_number_what":
    "Recursos compartidos anteriores ({ended, number}{what})",
  "admin.shares.site_showings_panel.show_on_these_sites": "Mostrar en estos sitios",
  "admin.shares.site_showings_panel.a_published_record_always_shows":
    "Un registro publicado siempre se muestra en su sitio de origen. Marque otros sitios de esta organización para mostrarlo también allí, tal como lo ve el público aquí: nunca los campos solo para el personal. Al retirarlo de la publicación, sale de todos los sitios.",
  "admin.shares.site_showings_panel.loading_the_sites_it_shows":
    "Cargando los sitios en los que se muestra…",
  "admin.shares.site_showings_panel.only_a_published_record_is":
    "Solo un registro publicado se muestra en otros sitios. Publíquelo primero.",
  "admin.shares.site_showings_panel.sites_this_record_shows_on":
    "Sitios en los que se muestra este registro",
  "admin.shares.site_showings_panel.home_site_always_shown": " (sitio de origen, siempre visible)",
  "admin.shares.site_showings_panel.a_published_record_always_shows_on":
    "Un registro publicado siempre se muestra en su sitio de origen.",
  "admin.shares.site_showings_panel.shown_on_site_its_visitors_see":
    "Se muestra en {site}. Sus visitantes lo ven como los visitantes de este sitio.",
  "admin.shares.site_showings_panel.no_longer_shown_on_site": "Ya no se muestra en {site}.",
  "admin.shares.site_showings_panel.the_list_of_sites_couldn_t":
    "No se pudo cargar la lista de sitios. {problem}",
  "admin.shares.site_showings_panel.shown_since_shown_at": "Se muestra desde {shownAt}",
  "admin.shares.model.offered_waiting_for_an_answer": "Ofrecido, en espera de respuesta",
  "admin.shares.model.shared": "Compartido",
  "admin.shares.model.declined": "Rechazado",
  "admin.shares.model.withdrawn": "Retirado",
  "admin.shares.model.removed_by_the_other_site": "Quitado por el otro sitio",
  "admin.shares.model.ended_the_item_was_deleted": "Terminado: se eliminó el objeto",
  "admin.shares.model.ended_the_item_moved_to_that": "Terminado: el objeto se trasladó a ese sitio",
  "admin.shares.model.an_item_not_shown_to_the":
    "Un objeto que no se muestra al público en este momento",
  "admin.shares.paging.that_s_all_of_them": "Eso es todo.",
  "admin.shares.paging.showing_added_more_what_what2": "Mostrando {added} más: {what}.{what2}",
  "admin.shares.paging.none_of_the_next_what_can":
    "Aquí no se puede mostrar nada del siguiente grupo de {what}. «Mostrar más» busca más adelante.",
  "admin.shares.paging.no_more_what_to_show": "No hay más {what} para mostrar.",
  "admin.shares.show_more.more_what_couldn_t_be_loaded": "No se pudo cargar más: {what}. {problem}",
  "admin.shares.show_more.show_more_what": "Mostrar más: {what}",
  "admin.sitedesign.exhibits_tab.loading": "Cargando…",
  "admin.sitedesign.exhibits_tab.exhibits": "Exhibiciones en línea",
  "admin.sitedesign.exhibits_tab.an_exhibit_tells_a_story":
    "Una exhibición en línea cuenta una historia a través de las propias páginas del sitio: una portada y luego sus páginas en orden, cada una con el menú de la exhibición. Primero cree las páginas en la pestaña Páginas. Los registros se muestran en ellas solo mientras sean públicos en este sitio.",
  "admin.sitedesign.exhibits_tab.this_site_has_no_pages":
    "Este sitio todavía no tiene páginas. Agregue las páginas de una exhibición en la pestaña Páginas.",
  "admin.sitedesign.exhibits_tab.this_site_has_no_exhibits":
    "Este sitio todavía no tiene exhibiciones en línea.",
  "admin.sitedesign.exhibits_tab.the_site_s_exhibits": "Las exhibiciones en línea del sitio",
  "admin.sitedesign.exhibits_tab.exhibit": "Exhibición",
  "admin.sitedesign.exhibits_tab.pages": "Páginas",
  "admin.sitedesign.exhibits_tab.on_view": "En exhibición",
  "admin.sitedesign.exhibits_tab.actions": "Acciones",
  "admin.sitedesign.exhibits_tab.this_exhibit_needs_fixing_choose":
    "Esta exhibición necesita correcciones: elija Editar.",
  "admin.sitedesign.exhibits_tab.no_days_set": "Sin fechas",
  "admin.sitedesign.exhibits_tab.add_an_exhibit": "Agregar una exhibición",
  "admin.sitedesign.exhibits_tab.title": "Título",
  "admin.sitedesign.exhibits_tab.cover_page": "Portada",
  "admin.sitedesign.exhibits_tab.the_page_the_exhibit_opens":
    "La página con la que se abre la exhibición: sus bloques son la portada.",
  "admin.sitedesign.exhibits_tab.its_pages_in_the_order":
    "Sus páginas, en el orden en que se leen:",
  "admin.sitedesign.exhibits_tab.no_pages_yet": "Todavía no hay páginas.",
  "admin.sitedesign.exhibits_tab.move_up": "Subir",
  "admin.sitedesign.exhibits_tab.move_down": "Bajar",
  "admin.sitedesign.exhibits_tab.take_out": "Sacar",
  "admin.sitedesign.exhibits_tab.a_page_to_add": "Una página para agregar",
  "admin.sitedesign.exhibits_tab.add_the_page": "Agregar la página",
  "admin.sitedesign.exhibits_tab.summary_optional": "Resumen (opcional)",
  "admin.sitedesign.exhibits_tab.plain_text_shown_on_the":
    "Texto sin formato, que se muestra en la portada bajo el título.",
  "admin.sitedesign.exhibits_tab.on_view_from_optional": "En exhibición desde (opcional)",
  "admin.sitedesign.exhibits_tab.a_day_written_yyyy_mm":
    "Un día escrito como YYYY-MM-DD, por ejemplo 2026-03-01.",
  "admin.sitedesign.exhibits_tab.on_view_until_optional": "En exhibición hasta (opcional)",
  "admin.sitedesign.exhibits_tab.shown_on_the_cover_the":
    "Se muestra en la portada. La exhibición sigue en línea después.",
  "admin.sitedesign.exhibits_tab.exhibits_saved_in_the_draft":
    "Exhibiciones guardadas en el borrador. Publique para mostrarlas.",
  "admin.sitedesign.exhibits_tab.save_exhibits": "Guardar exhibiciones",
  "admin.sitedesign.exhibits_tab.a_page_that_is_gone": "Una página que ya no existe",
  "admin.sitedesign.exhibits_tab.a_new_exhibit": "Una exhibición nueva",
  "admin.sitedesign.exhibits_tab.what_to_what2": "{what} a {what2}",
  "admin.sitedesign.exhibits_tab.edit_name": "Editar {name}",
  "admin.sitedesign.exhibits_tab.remove_name": "Quitar {name}",
  "admin.sitedesign.exhibits_tab.exhibit_page_n_page_id": "Página {n} de la exhibición: {pageId}",
  "admin.sitedesign.exhibits_tab.choose_a_page": "Elija una página",
  "admin.sitedesign.field_display.loading": "Cargando…",
  "admin.sitedesign.field_display.fields_shown": "Campos visibles",
  "admin.sitedesign.field_display.turn_a_field_off_to":
    "Desactive un campo para dejarlo fuera de las páginas públicas de este sitio y de los datos que envían. Los campos solo para el personal nunca se muestran y no aparecen aquí; la declaración de derechos siempre se muestra.",
  "admin.sitedesign.field_display.no_template_has_a_public":
    "Ninguna plantilla tiene todavía un campo público.",
  "admin.sitedesign.field_display.fields_saved_in_the_draft":
    "Campos guardados en el borrador. Publique para mostrar el cambio.",
  "admin.sitedesign.field_display.save_fields_shown": "Guardar campos visibles",
  "admin.sitedesign.field_display.field_always_shown": "{field} (siempre visible)",
  "admin.sitedesign.headers_footers_tab.loading": "Cargando…",
  "admin.sitedesign.headers_footers_tab.headers_and_footers": "Encabezados y pies de página",
  "admin.sitedesign.headers_footers_tab.this_site_has_one_header":
    "Este sitio tiene un encabezado y un pie de página, que se muestran en todas las páginas públicas. Un registro aparece en un enlace solo mientras sea público en este sitio.",
  "admin.sitedesign.headers_footers_tab.notice": "Aviso",
  "admin.sitedesign.headers_footers_tab.notice_text": "Texto del aviso",
  "admin.sitedesign.headers_footers_tab.starts": "Comienza",
  "admin.sitedesign.headers_footers_tab.ends": "Termina",
  "admin.sitedesign.headers_footers_tab.item_page_tabs": "Pestañas de la página del objeto",
  "admin.sitedesign.headers_footers_tab.type": "'{'type'}'",
  "admin.sitedesign.headers_footers_tab.first_tab": "Primera pestaña",
  "admin.sitedesign.headers_footers_tab.usually_about_this_type":
    "Normalmente: Acerca de este '{'type'}'",
  "admin.sitedesign.headers_footers_tab.second_tab": "Segunda pestaña",
  "admin.sitedesign.headers_footers_tab.usually_technical_details":
    "Normalmente: Detalles técnicos",
  "admin.sitedesign.headers_footers_tab.no_blocks_yet": "Todavía no hay bloques.",
  "admin.sitedesign.headers_footers_tab.move_up": "Subir",
  "admin.sitedesign.headers_footers_tab.move_down": "Bajar",
  "admin.sitedesign.headers_footers_tab.remove": "Quitar",
  "admin.sitedesign.headers_footers_tab.add_to_the_header": "Agregar al encabezado",
  "admin.sitedesign.headers_footers_tab.add_to_the_footer": "Agregar al pie de página",
  "admin.sitedesign.headers_footers_tab.header_and_footer_saved_in":
    "Encabezado y pie de página guardados en el borrador. Publique para mostrarlos.",
  "admin.sitedesign.headers_footers_tab.save_header_and_footer":
    "Guardar encabezado y pie de página",
  "admin.sitedesign.headers_footers_tab.header": "Encabezado",
  "admin.sitedesign.headers_footers_tab.footer": "Pie de página",
  "admin.sitedesign.headers_footers_tab.shown_on_every_public_page_under":
    "Se muestra en todas las páginas públicas, debajo del nombre y el logotipo del sitio.",
  "admin.sitedesign.headers_footers_tab.shown_at_the_foot_of_every":
    "Se muestra al final de todas las páginas públicas, junto con el menú del pie de página.",
  "admin.sitedesign.headers_footers_tab.this_computer_s_time_zone":
    "la zona horaria de esta computadora",
  "admin.sitedesign.headers_footers_tab.a_short_notice_shown_above_the":
    "Un aviso breve que se muestra sobre el encabezado en todas las páginas públicas desde su comienzo hasta su fin, por ejemplo, un cierre. Las horas están en {timeZoneName}. Deje los tres vacíos para no mostrar aviso.",
  "admin.sitedesign.headers_footers_tab.the_names_of_the_two_tabs":
    "Los nombres de las dos pestañas de la página de cada objeto. Deje una casilla vacía para usar el nombre habitual. En la primera, {what} representa el tipo del objeto, como fotografía o carta.",
  "admin.sitedesign.headers_footers_tab.part_block_value_type": "Bloque {value} de {part}: {type}",
  "admin.sitedesign.headers_footers_tab.a_new_part_block": "Un bloque nuevo de {part}",
  "admin.sitedesign.links.label": "Etiqueta",
  "admin.sitedesign.links.goes_to": "Lleva a",
  "admin.sitedesign.links.the_page": "La página",
  "admin.sitedesign.links.this_site_has_no_pages": "Este sitio todavía no tiene páginas",
  "admin.sitedesign.links.choose_a_page": "Elija una página",
  "admin.sitedesign.links.the_site_s_home_page": "La página de inicio del sitio",
  "admin.sitedesign.links.one_of_the_site_s_pages": "Una de las páginas del sitio",
  "admin.sitedesign.links.a_record": "Un registro",
  "admin.sitedesign.links.a_search": "Una búsqueda",
  "admin.sitedesign.links.a_web_address": "Una dirección web",
  "admin.sitedesign.links.the_record_s_id": "El ID del registro",
  "admin.sitedesign.links.search_for": "Buscar",
  "admin.sitedesign.links.web_address_https": "Dirección web (https://…)",
  "admin.sitedesign.media_tab.add_an_image": "Agregar una imagen",
  "admin.sitedesign.media_tab.images_for_this_site_s":
    "Imágenes para las propias páginas de este sitio, como carteles de cabecera: PNG, JPEG o WebP, hasta 5 MB. Describa cada una con palabras para las personas que no pueden verla. Las imágenes se agregan y se quitan de inmediato; no forman parte del borrador.",
  "admin.sitedesign.media_tab.a_new_image": "Una imagen nueva",
  "admin.sitedesign.media_tab.image": "Imagen",
  "admin.sitedesign.media_tab.what_the_image_shows_in": "Qué muestra la imagen, en palabras",
  "admin.sitedesign.media_tab.adding": "Agregando…",
  "admin.sitedesign.media_tab.add_image": "Agregar imagen",
  "admin.sitedesign.media_tab.this_site_s_images": "Imágenes de este sitio",
  "admin.sitedesign.media_tab.loading": "Cargando…",
  "admin.sitedesign.media_tab.no_images_yet": "Todavía no hay imágenes.",
  "admin.sitedesign.media_tab.this_image_failed_the_virus":
    "Esta imagen no pasó el análisis antivirus y no se muestra.",
  "admin.sitedesign.media_tab.this_image_is_being_checked":
    "Se está analizando esta imagen en busca de virus.",
  "admin.sitedesign.media_tab.remove_this_image_pages_that":
    "¿Quitar esta imagen? Las páginas que la muestran dejarán de mostrarla.",
  "admin.sitedesign.media_tab.remove_it": "Quitarla",
  "admin.sitedesign.media_tab.keep_it": "Conservarla",
  "admin.sitedesign.media_tab.change_description": "Cambiar descripción",
  "admin.sitedesign.media_tab.remove": "Quitar",
  "admin.sitedesign.media_tab.the_image_s_description": "La descripción de la imagen",
  "admin.sitedesign.media_tab.save_description": "Guardar descripción",
  "admin.sitedesign.media_tab.cancel": "Cancelar",
  "admin.sitedesign.media_tab.bytes_bytes": "{bytes} bytes",
  "admin.sitedesign.media_tab.to_fixed_kb": "{toFixed} KB",
  "admin.sitedesign.media_tab.to_fixed_mb": "{toFixed} MB",
  "admin.sitedesign.media_tab.image_added": "Imagen agregada.",
  "admin.sitedesign.media_tab.description_saved": "Descripción guardada.",
  "admin.sitedesign.media_tab.media_type_width_height_pixels_item":
    "{mediaType}, {width} × {height} píxeles, {item}",
  "admin.sitedesign.menus_tab.loading": "Cargando…",
  "admin.sitedesign.menus_tab.menus": "Menús",
  "admin.sitedesign.menus_tab.each_link_has_a_label":
    "Cada enlace tiene una etiqueta que ven las personas y un destino. Un registro aparece en el menú solo mientras sea público en este sitio.",
  "admin.sitedesign.menus_tab.no_links_yet": "Todavía no hay enlaces.",
  "admin.sitedesign.menus_tab.move_up": "Subir",
  "admin.sitedesign.menus_tab.move_down": "Bajar",
  "admin.sitedesign.menus_tab.remove": "Quitar",
  "admin.sitedesign.menus_tab.add_a_link_to_the": "Agregar un enlace al menú principal",
  "admin.sitedesign.menus_tab.add_a_link_to_the_2": "Agregar un enlace al menú del pie de página",
  "admin.sitedesign.menus_tab.menus_saved_in_the_draft":
    "Menús guardados en el borrador. Publique para mostrarlos.",
  "admin.sitedesign.menus_tab.save_menus": "Guardar menús",
  "admin.sitedesign.menus_tab.main_menu": "Menú principal",
  "admin.sitedesign.menus_tab.footer_menu": "Menú del pie de página",
  "admin.sitedesign.menus_tab.shown_in_the_header_of_every":
    "Se muestra en el encabezado de todas las páginas públicas, en este orden.",
  "admin.sitedesign.menus_tab.shown_in_the_footer_of_every":
    "Se muestra en el pie de todas las páginas públicas, en este orden.",
  "admin.sitedesign.menus_tab.link_index": "enlace {index}",
  "admin.sitedesign.menus_tab.a_menu_holds_at_most_max":
    "Un menú admite como máximo {MAX_MENU_ITEMS, number} enlaces.",
  "admin.sitedesign.news_events_tabs.keep_it": "Conservarlo",
  "admin.sitedesign.news_events_tabs.delete": "Eliminar",
  "admin.sitedesign.news_events_tabs.loading": "Cargando…",
  "admin.sitedesign.news_events_tabs.news": "Noticias",
  "admin.sitedesign.news_events_tabs.posts_shown_at_this_site":
    "Entradas que se muestran en /news de este sitio, las más recientes primero. Cada entrada se guarda por separado; solo las publicadas están en el sitio público.",
  "admin.sitedesign.news_events_tabs.no_news_yet": "Todavía no hay noticias.",
  "admin.sitedesign.news_events_tabs.published": "Publicada",
  "admin.sitedesign.news_events_tabs.draft": "Borrador",
  "admin.sitedesign.news_events_tabs.edit": "Editar",
  "admin.sitedesign.news_events_tabs.write_a_post": "Escribir una entrada",
  "admin.sitedesign.news_events_tabs.a_new_post": "Una entrada nueva",
  "admin.sitedesign.news_events_tabs.edit_the_post": "Editar la entrada",
  "admin.sitedesign.news_events_tabs.title": "Título",
  "admin.sitedesign.news_events_tabs.address": "Dirección",
  "admin.sitedesign.news_events_tabs.after_news_lower_case_letters":
    "Después de /news/: letras minúsculas, dígitos y guiones, por ejemplo opening-hours.",
  "admin.sitedesign.news_events_tabs.date": "Fecha",
  "admin.sitedesign.news_events_tabs.written_2026_12_01": "Escrita como 2026-12-01.",
  "admin.sitedesign.news_events_tabs.text": "Texto",
  "admin.sitedesign.news_events_tabs.plain_text_leave_a_blank":
    "Texto sin formato. Deje una línea en blanco entre párrafos.",
  "admin.sitedesign.news_events_tabs.shown": "Visible",
  "admin.sitedesign.news_events_tabs.save_the_post": "Guardar la entrada",
  "admin.sitedesign.news_events_tabs.cancel": "Cancelar",
  "admin.sitedesign.news_events_tabs.post_saved": "Entrada guardada.",
  "admin.sitedesign.news_events_tabs.events": "Eventos",
  "admin.sitedesign.news_events_tabs.no_events_yet": "Todavía no hay eventos.",
  "admin.sitedesign.news_events_tabs.add_an_event": "Agregar un evento",
  "admin.sitedesign.news_events_tabs.a_new_event": "Un evento nuevo",
  "admin.sitedesign.news_events_tabs.edit_the_event": "Editar el evento",
  "admin.sitedesign.news_events_tabs.starts": "Comienza",
  "admin.sitedesign.news_events_tabs.ends": "Termina",
  "admin.sitedesign.news_events_tabs.place_optional": "Lugar (opcional)",
  "admin.sitedesign.news_events_tabs.description_optional": "Descripción (opcional)",
  "admin.sitedesign.news_events_tabs.save_the_event": "Guardar el evento",
  "admin.sitedesign.news_events_tabs.other_sites_events": "Eventos de otros sitios",
  "admin.sitedesign.news_events_tabs.the_published_coming_events_of":
    "Los eventos publicados y próximos de todos los demás sitios de este servidor. Al importar uno se crea una copia que pertenece a este sitio y que puede cambiar; no queda nada vinculado.",
  "admin.sitedesign.news_events_tabs.show_other_sites_events": "Mostrar eventos de otros sitios",
  "admin.sitedesign.news_events_tabs.no_other_site_has_coming":
    "Ningún otro sitio tiene eventos próximos.",
  "admin.sitedesign.news_events_tabs.draft_not_shown_on_the_public":
    "Borrador: no se muestra en el sitio público",
  "admin.sitedesign.news_events_tabs.delete_props_for_good": "Eliminar {props} definitivamente",
  "admin.sitedesign.news_events_tabs.post_title": "Entrada: {title}",
  "admin.sitedesign.news_events_tabs.date_news_slug_what": "{date} · /news/{slug} · {what}",
  "admin.sitedesign.news_events_tabs.event_saved": "Evento guardado.",
  "admin.sitedesign.news_events_tabs.title_imported_as_a_draft_of":
    "{title} se importó como borrador propio de este sitio.",
  "admin.sitedesign.news_events_tabs.events_shown_at_this_site_s":
    "Eventos que se muestran en /events de este sitio mientras no hayan terminado, los más próximos primero. Aquí las horas están en {timeZone}; el sitio público las muestra en la zona horaria de su organización.",
  "admin.sitedesign.news_events_tabs.event_title": "Evento: {title}",
  "admin.sitedesign.news_events_tabs.another_site": "otro sitio",
  "admin.sitedesign.news_events_tabs.imported_from_site": "importado de {site}",
  "admin.sitedesign.news_events_tabs.import_title": "Importar {title}",
  "admin.sitedesign.open_site.view_the_site_with_the": "Ver el sitio con la barra de edición",
  "admin.sitedesign.open_site.this_site_has_no_public_address":
    "Este sitio todavía no tiene dirección pública, así que no se puede abrir. Un administrador del sistema le asigna una en Configuración del sistema › Sitios.",
  "admin.sitedesign.open_site.something_went_wrong_try_again": "Algo salió mal. Intente de nuevo.",
  "admin.sitedesign.open_site.your_browser_didn_t_open_a":
    "Su navegador no abrió una pestaña nueva. Permita las ventanas emergentes para Oculus e intente de nuevo.",
  "admin.sitedesign.page_editor.powered_by_oculus": "Con tecnología de Oculus",
  "admin.sitedesign.page_editor.headers_and_footers": "Encabezados y pies de página",
  "admin.sitedesign.page_editor.back_to_pages": "Volver a Páginas",
  "admin.sitedesign.page_editor.edit_page": "Editar página",
  "admin.sitedesign.page_editor.only_this_site_s_managers":
    "Solo los administradores de este sitio y los administradores del sistema pueden editar sus páginas.",
  "admin.sitedesign.page_editor.loading": "Cargando…",
  "admin.sitedesign.page_editor.this_page_isn_t_there":
    "Esta página ya no existe: es posible que se haya quitado.",
  "admin.sitedesign.page_editor.the_page": "La página",
  "admin.sitedesign.page_editor.title": "Título",
  "admin.sitedesign.page_editor.this_page_has_no_blocks": "Esta página todavía no tiene bloques.",
  "admin.sitedesign.page_editor.done": "Listo",
  "admin.sitedesign.page_editor.edit": "Editar",
  "admin.sitedesign.page_editor.move_up": "Subir",
  "admin.sitedesign.page_editor.move_down": "Bajar",
  "admin.sitedesign.page_editor.remove": "Quitar",
  "admin.sitedesign.page_editor.a_new_block": "Un bloque nuevo",
  "admin.sitedesign.page_editor.add_the_block": "Agregar el bloque",
  "admin.sitedesign.page_editor.page_saved_in_the_draft":
    "Página guardada en el borrador. Publique el diseño para mostrarla.",
  "admin.sitedesign.page_editor.save_the_page": "Guardar la página",
  "admin.sitedesign.pages_tab.move_up": "Subir",
  "admin.sitedesign.pages_tab.move_down": "Bajar",
  "admin.sitedesign.pages_tab.remove": "Quitar",
  "admin.sitedesign.pages_tab.a_new_block": "Un bloque nuevo",
  "admin.sitedesign.pages_tab.add_the_block": "Agregar el bloque",
  "admin.sitedesign.pages_tab.loading": "Cargando…",
  "admin.sitedesign.pages_tab.pages": "Páginas",
  "admin.sitedesign.pages_tab.the_site_s_own_pages":
    "Las propias páginas del sitio, como Quiénes somos o Visítenos. Cada una tiene una dirección en el sitio, como /about. Una imagen se muestra en la página pública solo mientras su registro sea público en este sitio.",
  "admin.sitedesign.pages_tab.this_site_has_no_pages": "Este sitio todavía no tiene páginas.",
  "admin.sitedesign.pages_tab.edit_as_on_the_site": "Editar como se ve en el sitio",
  "admin.sitedesign.pages_tab.edit": "Editar",
  "admin.sitedesign.pages_tab.this_page_needs_fixing_choose":
    "Esta página necesita correcciones: elija Editar.",
  "admin.sitedesign.pages_tab.add_a_page": "Agregar una página",
  "admin.sitedesign.pages_tab.legal_pages": "Páginas legales",
  "admin.sitedesign.pages_tab.the_privacy_notice_terms_of":
    "El aviso de privacidad, los términos de uso y la declaración de accesibilidad tienen cada uno una dirección fija. Mientras uno esté publicado, todas las páginas públicas enlazan a él desde el pie de página. Redacte usted el texto, o parta del texto inicial de Oculus.",
  "admin.sitedesign.pages_tab.the_starter_wording_is_a":
    "El texto inicial es un punto de partida, no asesoría legal. Complete cada palabra entre [corchetes] (la página no se puede publicar mientras quede alguno), quite lo que no corresponda y pida al abogado de su organización que revise cada página antes de publicarla.",
  "admin.sitedesign.pages_tab.the_starter_wording_describes_these":
    "El texto inicial describe estas funciones solo cuando el sitio las usa. Este sitio usa:",
  "admin.sitedesign.pages_tab.nothing_was_ticked_from_the":
    "No se marcó nada a partir de la configuración y las páginas del sitio: marque lo que usa el sitio.",
  "admin.sitedesign.pages_tab.a_new_page": "Una página nueva",
  "admin.sitedesign.pages_tab.title": "Título",
  "admin.sitedesign.pages_tab.address": "Dirección",
  "admin.sitedesign.pages_tab.alone_makes_this_the_site":
    "Solo / la convierte en la página de inicio del sitio. En caso contrario, empieza con / y sigue con letras minúsculas, dígitos y guiones, como /about o /visit/hours.",
  "admin.sitedesign.pages_tab.global_blocks": "Bloques globales",
  "admin.sitedesign.pages_tab.a_global_block_is_edited":
    "Un bloque global se edita una sola vez y se muestra en todas las páginas donde lo coloque, como su horario de atención. Si lo cambia aquí, también cambian todas las páginas que lo muestran.",
  "admin.sitedesign.pages_tab.this_site_has_no_global":
    "Este sitio todavía no tiene bloques globales.",
  "admin.sitedesign.pages_tab.not_on_any_page": "No está en ninguna página",
  "admin.sitedesign.pages_tab.this_global_block_needs_fixing":
    "Este bloque global necesita correcciones: elija Editar.",
  "admin.sitedesign.pages_tab.add_a_global_block": "Agregar un bloque global",
  "admin.sitedesign.pages_tab.a_new_global_block": "Un bloque global nuevo",
  "admin.sitedesign.pages_tab.name": "Nombre",
  "admin.sitedesign.pages_tab.for_you_and_other_staff":
    "Para usted y el resto del personal: no se muestra en el sitio público.",
  "admin.sitedesign.pages_tab.pages_saved_in_the_draft":
    "Páginas guardadas en el borrador. Publique para mostrarlas.",
  "admin.sitedesign.pages_tab.save_pages": "Guardar páginas",
  "admin.sitedesign.pages_tab.find_a_record_by_words": "Buscar un registro por palabras",
  "admin.sitedesign.pages_tab.find": "Buscar",
  "admin.sitedesign.pages_tab.no_records_match": "Ningún registro coincide.",
  "admin.sitedesign.pages_tab.records_found": "Registros encontrados",
  "admin.sitedesign.pages_tab.chosen": "Elegido",
  "admin.sitedesign.pages_tab.popup": "Ventana emergente",
  "admin.sitedesign.pages_tab.show_one_of_your_global":
    "Muestre uno de sus bloques globales en un recuadro al pie de esta página, que los visitantes pueden cerrar. Que sea breve. Cuando un visitante lo cierra, una pequeña cookie de su sitio público evita que vuelva a aparecer durante un año (el recuadro se lo indica a los visitantes). Para mostrarlo de nuevo a todos, ponga el texto en un bloque global nuevo.",
  "admin.sitedesign.pages_tab.popup_title": "Título de la ventana emergente",
  "admin.sitedesign.pages_tab.shown_at_the_top_of":
    "Se muestra en la parte superior del recuadro, por ejemplo Cerrado por las fiestas.",
  "admin.sitedesign.pages_tab.size": "Tamaño",
  "admin.sitedesign.pages_tab.heading": "Encabezado",
  "admin.sitedesign.pages_tab.text": "Texto",
  "admin.sitedesign.pages_tab.plain_text_leave_a_blank":
    "Texto sin formato. Deje una línea en blanco entre párrafos.",
  "admin.sitedesign.pages_tab.the_site_image_s_id": "El ID de la imagen del sitio",
  "admin.sitedesign.pages_tab.the_digital_asset_s_record": "El ID de registro del recurso digital",
  "admin.sitedesign.pages_tab.one_of_this_site_s":
    "Una de las imágenes propias de este sitio, por su ID.",
  "admin.sitedesign.pages_tab.its_first_image_shows_while":
    "Su primera imagen se muestra mientras el recurso sea público en este sitio.",
  "admin.sitedesign.pages_tab.what_the_image_shows_in": "Qué muestra la imagen, en palabras",
  "admin.sitedesign.pages_tab.caption_optional": "Pie de foto (opcional)",
  "admin.sitedesign.pages_tab.which_form": "Qué formulario",
  "admin.sitedesign.pages_tab.introduction_optional": "Introducción (opcional)",
  "admin.sitedesign.pages_tab.plain_text_shown_above_the":
    "Texto sin formato que se muestra sobre el formulario.",
  "admin.sitedesign.pages_tab.remove_link": "Quitar enlace",
  "admin.sitedesign.pages_tab.add_a_link": "Agregar un enlace",
  "admin.sitedesign.pages_tab.search_box_label_optional":
    "Etiqueta del cuadro de búsqueda (opcional)",
  "admin.sitedesign.pages_tab.left_empty_search_the_collection":
    "Si se deja vacío: Buscar en la colección.",
  "admin.sitedesign.pages_tab.heading_optional": "Encabezado (opcional)",
  "admin.sitedesign.pages_tab.the_site_s_published_collections":
    "Las colecciones y fondos publicados del sitio como tarjetas, cada una con una imagen, su descripción y un enlace Ver.",
  "admin.sitedesign.pages_tab.how_many_records": "Cuántos registros",
  "admin.sitedesign.pages_tab.the_site_s_browse_facets":
    "Las facetas de exploración del sitio, como enlaces a búsquedas.",
  "admin.sitedesign.pages_tab.the_collection_s_record_id": "El ID de registro de la colección",
  "admin.sitedesign.pages_tab.the_fonds_record_id": "El ID de registro del fondo",
  "admin.sitedesign.pages_tab.its_published_parts_show_as":
    "Sus partes publicadas se muestran en cuadrícula mientras sea pública en este sitio.",
  "admin.sitedesign.pages_tab.its_published_finding_aid_tree":
    "El árbol de su instrumento de descripción publicado se muestra mientras sea público en este sitio.",
  "admin.sitedesign.pages_tab.how_many_items": "Cuántos objetos",
  "admin.sitedesign.pages_tab.the_featured_record_s_id": "El ID del registro destacado",
  "admin.sitedesign.pages_tab.shown_with_its_image_and":
    "Se muestra con su imagen y título mientras sea público en este sitio.",
  "admin.sitedesign.pages_tab.left_empty_browse_by_decade":
    "Si se deja vacío: Explorar por década.",
  "admin.sitedesign.pages_tab.left_empty_latest_arrivals":
    "Si se deja vacío: Últimas incorporaciones.",
  "admin.sitedesign.pages_tab.every_decade_the_site_s":
    "Cada década que abarcan los registros públicos del sitio, como enlaces a búsquedas.",
  "admin.sitedesign.pages_tab.each_place_shows_as_a":
    "Cada lugar aparece como un marcador donde tiene una posición, y en una lista, mientras sea público en este sitio. Su posición se hace pública solo aquí. Las imágenes del mapa vienen del proveedor indicado en Configuración del sistema, que ve la dirección de cada visitante: indíquelo en el aviso de privacidad del sitio.",
  "admin.sitedesign.pages_tab.each_record_shows_by_its":
    "Cada registro se muestra con su primera imagen mientras sea público en este sitio.",
  "admin.sitedesign.pages_tab.a_place_record_with_its":
    "Un registro de lugar, con su latitud y longitud para el marcador.",
  "admin.sitedesign.pages_tab.a_digital_asset_with_an":
    "Un recurso digital con una imagen, o cualquier registro público que tenga una.",
  "admin.sitedesign.pages_tab.add_a_place": "Agregar un lugar",
  "admin.sitedesign.pages_tab.add_a_frame": "Agregar un fotograma",
  "admin.sitedesign.pages_tab.the_postcard_s_record_id": "El ID de registro de la postal",
  "admin.sitedesign.pages_tab.shown_with_its_image_its":
    "Se muestra con su imagen, su título y su mensaje mientras sea pública en este sitio.",
  "admin.sitedesign.pages_tab.message_optional": "Mensaje (opcional)",
  "admin.sitedesign.pages_tab.global_block": "Bloque global",
  "admin.sitedesign.pages_tab.shared_with_other_pages_edit":
    "Compartido con otras páginas: edítelo en Bloques globales.",
  "admin.sitedesign.pages_tab.a_record_s_image": "La imagen de un registro",
  "admin.sitedesign.pages_tab.an_image_from_the_site_s": "Una imagen de los medios del sitio",
  "admin.sitedesign.pages_tab.list_of_links": "Lista de enlaces",
  "admin.sitedesign.pages_tab.a_form": "Un formulario",
  "admin.sitedesign.pages_tab.search_box": "Cuadro de búsqueda",
  "admin.sitedesign.pages_tab.browse_facets": "Facetas de exploración",
  "admin.sitedesign.pages_tab.item_grid": "Cuadrícula de objetos",
  "admin.sitedesign.pages_tab.finding_aid_tree": "Árbol del instrumento de descripción",
  "admin.sitedesign.pages_tab.featured_item": "Objeto destacado",
  "admin.sitedesign.pages_tab.recent_additions": "Incorporaciones recientes",
  "admin.sitedesign.pages_tab.collections": "Colecciones",
  "admin.sitedesign.pages_tab.decade_bar": "Barra de décadas",
  "admin.sitedesign.pages_tab.film_strip": "Tira de película",
  "admin.sitedesign.pages_tab.departure_board": "Tablero de salidas",
  "admin.sitedesign.pages_tab.postcard": "Postal",
  "admin.sitedesign.pages_tab.map": "Mapa",
  "admin.sitedesign.pages_tab.contact_form": "Formulario de contacto",
  "admin.sitedesign.pages_tab.research_request": "Solicitud de investigación",
  "admin.sitedesign.pages_tab.donation_offer": "Ofrecimiento de donación",
  "admin.sitedesign.pages_tab.asks_for_a_name_an_email":
    "Pide un nombre, una dirección de correo electrónico, un número de teléfono opcional y un mensaje.",
  "admin.sitedesign.pages_tab.asks_for_a_name_an_email_2":
    "Pide un nombre, una dirección de correo electrónico, qué está investigando, qué le gustaría ver y los registros que ya conoce.",
  "admin.sitedesign.pages_tab.asks_for_a_name_an_email_3":
    "Pide un nombre, una dirección de correo electrónico, qué le gustaría ofrecer y cómo llegó a tenerlo.",
  "admin.sitedesign.pages_tab.image": "Imagen",
  "admin.sitedesign.pages_tab.site_image": "Imagen del sitio",
  "admin.sitedesign.pages_tab.links": "Enlaces",
  "admin.sitedesign.pages_tab.form": "Formulario",
  "admin.sitedesign.pages_tab.block_value_type": "Bloque {value}: {type}",
  "admin.sitedesign.pages_tab.page_name": "Página: {name}",
  "admin.sitedesign.pages_tab.ticked_from_the_site_s_settings":
    "Marcado a partir de la configuración y las páginas del sitio: {picked}. Revise usted el resto, como el formulario en línea de escritura de donación.",
  "admin.sitedesign.pages_tab.add_the_title_from_the_starter":
    "Agregar {title} a partir del texto inicial",
  "admin.sitedesign.pages_tab.add_the_title": "Agregar {title}",
  "admin.sitedesign.pages_tab.the_page_what": "La página «{what}»",
  "admin.sitedesign.pages_tab.global_block_name": "Bloque global: {name}",
  "admin.sitedesign.pages_tab.on_where": "En {where}",
  "admin.sitedesign.pages_tab.edit_name": "Editar {name}",
  "admin.sitedesign.pages_tab.remove_name": "Quitar {name}",
  "admin.sitedesign.pages_tab.to_remove_it_take_it_off":
    "Para quitarlo, primero sáquelo de {count, plural, one {esa página} other {esas páginas}}.",
  "admin.sitedesign.pages_tab.a_global_block_holds_at_least":
    "Un bloque global contiene al menos un bloque.",
  "admin.sitedesign.pages_tab.still_in_square_brackets_on_this":
    "Aún entre corchetes en esta página ({left, number}), para completar o quitar antes de publicar",
  "admin.sitedesign.pages_tab.use_title": "Usar {title}",
  "admin.sitedesign.pages_tab.no_popup": "Sin ventana emergente",
  "admin.sitedesign.pages_tab.a_global_block_that_is_gone": "Un bloque global que ya no existe",
  "admin.sitedesign.pages_tab.section_heading": "Encabezado de sección",
  "admin.sitedesign.pages_tab.smaller_heading": "Encabezado menor",
  "admin.sitedesign.pages_tab.kind_what_visitors_send_arrives_in":
    "{kind} Lo que envían los visitantes llega a Envíos del público.",
  "admin.sitedesign.pages_tab.link_value": "Enlace {value}",
  "admin.sitedesign.pages_tab.1_to_max_recent_items_number":
    "De 1 a {MAX_RECENT_ITEMS, number}: los registros públicos agregados o cambiados más recientemente en el sitio.",
  "admin.sitedesign.pages_tab.1_to_max_grid_items_number": "De 1 a {MAX_GRID_ITEMS, number}.",
  "admin.sitedesign.pages_tab.1_to_max_recent_items_number_2":
    "De 1 a {MAX_RECENT_ITEMS, number}: los registros públicos más nuevos, como un tablero de salidas.",
  "admin.sitedesign.pages_tab.place": "Lugar",
  "admin.sitedesign.pages_tab.frame": "Fotograma",
  "admin.sitedesign.pages_tab.item_value_record_id": "{item} {value}: ID de registro",
  "admin.sitedesign.pages_tab.remove_item_value": "Quitar {item} {value}",
  "admin.sitedesign.redirects_tab.redirects_from_old_links": "Redirecciones desde enlaces antiguos",
  "admin.sitedesign.redirects_tab.when_someone_follows_an_old":
    "Cuando alguien sigue un enlace antiguo a este sitio, como uno de su antiguo archivo en Omeka S, y allí ya no hay ninguna página, envíelo a la dirección nueva. Una redirección funciona en cuanto la guarda: no forma parte del borrador del diseño.",
  "admin.sitedesign.redirects_tab.add_a_redirect": "Agregar una redirección",
  "admin.sitedesign.redirects_tab.old_link": "Enlace antiguo",
  "admin.sitedesign.redirects_tab.a_path_on_this_site":
    "Una ruta en la dirección de este sitio, como /s/archive/item/123. Puede pegar la dirección antigua completa.",
  "admin.sitedesign.redirects_tab.new_address": "Dirección nueva",
  "admin.sitedesign.redirects_tab.a_path_on_this_site_2":
    "Una ruta en este sitio, como /pages/about o /search?q=mill. Nunca otro sitio web.",
  "admin.sitedesign.redirects_tab.add_redirect": "Agregar redirección",
  "admin.sitedesign.redirects_tab.save_change": "Guardar cambio",
  "admin.sitedesign.redirects_tab.cancel": "Cancelar",
  "admin.sitedesign.redirects_tab.old_links_to_it_will":
    "Los enlaces antiguos a esa dirección volverán a mostrar «Página no encontrada».",
  "admin.sitedesign.redirects_tab.loading": "Cargando…",
  "admin.sitedesign.redirects_tab.no_redirects_yet": "Todavía no hay redirecciones.",
  "admin.sitedesign.redirects_tab.goes_to": "Lleva a",
  "admin.sitedesign.redirects_tab.changed": "Cambiada",
  "admin.sitedesign.redirects_tab.actions": "Acciones",
  "admin.sitedesign.redirects_tab.show_more_redirects": "Mostrar más redirecciones",
  "admin.sitedesign.redirects_tab.saved_from_now_goes_to_to":
    "Guardado: {from} ahora lleva a {to}.",
  "admin.sitedesign.redirects_tab.changed_from_now_goes_to_to":
    "Cambiado: {from} ahora lleva a {to}.",
  "admin.sitedesign.redirects_tab.removed_the_redirect_from_old":
    "Se quitó la redirección desde {old}.",
  "admin.sitedesign.redirects_tab.change_where_changing_goes": "Cambiar adónde lleva {changing}",
  "admin.sitedesign.redirects_tab.remove_the_redirect_from_removing":
    "¿Quitar la redirección desde {removing}?",
  "admin.sitedesign.redirects_tab.remove_redirect": "Quitar redirección",
  "admin.sitedesign.redirects_tab.total2_redirects_by_old_link":
    "{total, plural, one {# redirección} other {{total2} redirecciones}}, por enlace antiguo",
  "admin.sitedesign.redirects_tab.change_from": "Cambiar {from}",
  "admin.sitedesign.redirects_tab.remove_from": "Quitar {from}",
  "admin.sitedesign.search_tab.loading": "Cargando…",
  "admin.sitedesign.search_tab.search_and_sharing": "Búsqueda y uso compartido",
  "admin.sitedesign.search_tab.these_take_effect_as_soon":
    "Estos cambios se aplican en cuanto los guarda: no forman parte del borrador del diseño.",
  "admin.sitedesign.search_tab.search_engines": "Motores de búsqueda",
  "admin.sitedesign.search_tab.this_asks_search_engines_not":
    "Esto pide a los motores de búsqueda que no incluyan el sitio en sus resultados. No lo oculta: cualquiera que tenga su dirección puede abrirlo. Para que el público no lo vea, cambie su acceso público.",
  "admin.sitedesign.search_tab.description": "Descripción",
  "admin.sitedesign.search_tab.one_line_about_the_site":
    "Una línea sobre el sitio, que se muestra cuando un motor de búsqueda lista sus páginas o cuando se comparten. Texto sin formato; déjela vacía si no quiere ninguna.",
  "admin.sitedesign.search_tab.saved_the_public_site_uses":
    "Guardado. El sitio público ya los usa.",
  "admin.sitedesign.search_tab.save_search_and_sharing": "Guardar búsqueda y uso compartido",
  "admin.sitedesign.search_tab.let_search_engines_list_this_site":
    "Permitir que los motores de búsqueda incluyan este sitio",
  "admin.sitedesign.search_tab.ask_search_engines_not_to_list":
    "Pedir a los motores de búsqueda que no incluyan este sitio",
  "admin.sitedesign.site_design.how_this_site_s_public":
    "Cómo se ven las páginas públicas de este sitio: sus menús, páginas propias, encabezado y pie de página, tema, colores, tipos de letra y logotipo. Sus cambios se guardan como borrador: el sitio público los muestra cuando los publica.",
  "admin.sitedesign.site_design.only_this_site_s_managers":
    "Solo los administradores de este sitio y los administradores del sistema pueden cambiar su diseño.",
  "admin.sitedesign.site_design.design": "Diseño",
  "admin.sitedesign.site_design.there_is_no_such_tab": "Esa pestaña no existe.",
  "admin.sitedesign.site_design.loading": "Cargando…",
  "admin.sitedesign.site_design.throw_these_changes_away": "¿Descartar estos cambios?",
  "admin.sitedesign.site_design.throw_them_away": "Descartarlos",
  "admin.sitedesign.site_design.keep_them": "Conservarlos",
  "admin.sitedesign.site_design.the_accessibility_check_found_things":
    "La revisión de accesibilidad encontró cosas que pueden dificultar el uso del sitio. Revíselas antes de publicar:",
  "admin.sitedesign.site_design.go_back_and_fix_them": "Volver y corregirlas",
  "admin.sitedesign.site_design.publish_anyway": "Publicar de todos modos",
  "admin.sitedesign.site_design.publish_changes": "Publicar cambios",
  "admin.sitedesign.site_design.discard_changes": "Descartar cambios",
  "admin.sitedesign.site_design.someone_else_changed_this_while":
    "Otra persona cambió esto mientras usted lo tenía abierto, así que su cambio no se guardó. Cargue su versión y vuelva a hacer el cambio.",
  "admin.sitedesign.site_design.their_version_couldn_t_be":
    "No se pudo cargar su versión. Revise su conexión e intente de nuevo.",
  "admin.sitedesign.site_design.load_their_version": "Cargar su versión",
  "admin.sitedesign.site_design.this_site_s_own_colours":
    "Los colores y tipos de letra propios de este sitio se guardaron en una forma que esta versión de Oculus no puede leer, así que se usan los del tema. Su próximo guardado aquí los reemplaza.",
  "admin.sitedesign.site_design.no_themes_are_installed_yet":
    "Todavía no hay temas instalados. Un administrador del sistema los instala en Configuración del sistema.",
  "admin.sitedesign.site_design.themes": "Temas",
  "admin.sitedesign.site_design.a_theme_sets_the_colours":
    "Un tema define los colores, tipos de letra y formas de las páginas públicas. Los colores y tipos de letra propios de su sitio se conservan cuando cambia de tema.",
  "admin.sitedesign.site_design.this_site_s_theme": "El tema de este sitio",
  "admin.sitedesign.site_design.apply": "Aplicar",
  "admin.sitedesign.site_design.not_now": "Ahora no",
  "admin.sitedesign.site_design.apply_anyway": "Aplicar de todos modos",
  "admin.sitedesign.site_design.these_colours_are_too_low":
    "Estos colores tienen muy poco contraste: el texto es difícil de leer para muchas personas. Cámbielos:",
  "admin.sitedesign.site_design.these_colours_pass_but_only":
    "Estos colores pasan, pero apenas. El texto puede ser difícil de leer para algunas personas:",
  "admin.sitedesign.site_design.choose_a_theme_on_the":
    "Elija primero un tema en la pestaña Temas. Después podrá cambiar aquí sus colores y tipos de letra.",
  "admin.sitedesign.site_design.colours_and_fonts_saved": "Colores y tipos de letra guardados.",
  "admin.sitedesign.site_design.colours_and_fonts": "Colores y tipos de letra",
  "admin.sitedesign.site_design.leave_a_colour_empty_to":
    "Deje un color vacío para usar el del tema. Los colores se escriben como # y seis dígitos o letras de la a a la f, por ejemplo #1d4f73. Al guardar se comprueba que el texto siga siendo legible sobre su fondo.",
  "admin.sitedesign.site_design.the_theme_s_own_colours":
    "No se pudieron cargar los colores y tipos de letra propios del tema, así que no se muestran junto a los campos. Aun así puede cambiar y guardar los del sitio.",
  "admin.sitedesign.site_design.colours": "Colores",
  "admin.sitedesign.site_design.fonts": "Tipos de letra",
  "admin.sitedesign.site_design.some_colours_are_too_low":
    "Algunos colores tienen tan poco contraste que no se pueden leer, así que no se guardó nada. Están marcados arriba.",
  "admin.sitedesign.site_design.save_colours_and_fonts": "Guardar colores y tipos de letra",
  "admin.sitedesign.site_design.choose_a_theme_on_the_2":
    "Elija primero un tema en la pestaña Temas. Después podrá elegir aquí cómo se distribuye cada tipo de página.",
  "admin.sitedesign.site_design.page_templates": "Plantillas de página",
  "admin.sitedesign.site_design.how_each_kind_of_public":
    "Cómo se distribuye cada tipo de página pública. «La del tema» sigue lo que elija el tema, ahora y después de que se actualice.",
  "admin.sitedesign.site_design.the_page_not_found_restricted":
    "Las páginas de no encontrada, restringida y contraseña tienen una sola distribución cada una.",
  "admin.sitedesign.site_design.layouts_saved_in_the_draft":
    "Distribuciones guardadas en el borrador. Publique para mostrarlas.",
  "admin.sitedesign.site_design.save_layouts": "Guardar distribuciones",
  "admin.sitedesign.site_design.logo": "Logotipo",
  "admin.sitedesign.site_design.a_png_jpeg_or_webp":
    "Una imagen PNG, JPEG o WebP que se muestra en el encabezado de las páginas públicas, de 2 MB y 4,000 píxeles por lado como máximo. Descríbala con palabras para las personas que no pueden verla (por ejemplo, el nombre de la organización tal como lo escribe el logotipo).",
  "admin.sitedesign.site_design.this_site_has_no_logo":
    "Este sitio no tiene logotipo; en su lugar se muestra su nombre.",
  "admin.sitedesign.site_design.the_logo_is_waiting_to":
    "El logotipo está en espera del análisis antivirus. Vuelva a cargar la página en un minuto para verlo.",
  "admin.sitedesign.site_design.the_logo_didn_t_pass":
    "El logotipo no pasó el análisis antivirus, así que no se muestra en el sitio. Guarde otra imagen.",
  "admin.sitedesign.site_design.the_site_s_logo": "El logotipo del sitio",
  "admin.sitedesign.site_design.change_description": "Cambiar descripción",
  "admin.sitedesign.site_design.take_the_logo_off": "Quitar el logotipo",
  "admin.sitedesign.site_design.the_logo_s_description": "La descripción del logotipo",
  "admin.sitedesign.site_design.save_description": "Guardar descripción",
  "admin.sitedesign.site_design.cancel": "Cancelar",
  "admin.sitedesign.site_design.a_new_logo": "Un logotipo nuevo",
  "admin.sitedesign.site_design.logo_image": "Imagen del logotipo",
  "admin.sitedesign.site_design.a_new_logo_image": "Una imagen de logotipo nueva",
  "admin.sitedesign.site_design.what_the_logo_shows_in": "Qué muestra el logotipo, en palabras",
  "admin.sitedesign.site_design.save_logo": "Guardar logotipo",
  "admin.sitedesign.site_design.menus": "Menús",
  "admin.sitedesign.site_design.pages": "Páginas",
  "admin.sitedesign.site_design.exhibits": "Exhibiciones en línea",
  "admin.sitedesign.site_design.theme_settings": "Configuración del tema",
  "admin.sitedesign.site_design.headers_and_footers": "Encabezados y pies de página",
  "admin.sitedesign.site_design.redirects": "Redirecciones",
  "admin.sitedesign.site_design.search_and_sharing": "Búsqueda y uso compartido",
  "admin.sitedesign.site_design.media": "Medios",
  "admin.sitedesign.site_design.news": "Noticias",
  "admin.sitedesign.site_design.events": "Eventos",
  "admin.sitedesign.site_design.design_what": "Diseño{what}",
  "admin.sitedesign.site_design.the_theme_colours_and_fonts":
    "el tema, los colores y los tipos de letra",
  "admin.sitedesign.site_design.the_menus": "los menús",
  "admin.sitedesign.site_design.the_pages": "las páginas",
  "admin.sitedesign.site_design.the_header_and_footer": "el encabezado y el pie de página",
  "admin.sitedesign.site_design.the_fields_shown": "los campos visibles",
  "admin.sitedesign.site_design.published_the_public_site_shows_your":
    "Publicado. El sitio público ya muestra sus cambios.",
  "admin.sitedesign.site_design.your_changes_were_thrown_away_the":
    "Se descartaron sus cambios. El sitio se ve como antes.",
  "admin.sitedesign.site_design.not_published_yet_parts_visitors_still":
    "Sin publicar todavía: {parts}. Los visitantes aún ven el sitio como estaba.",
  "admin.sitedesign.site_design.their_version_is_loaded_make_your":
    "Se cargó su versión. Vuelva a hacer el cambio.",
  "admin.sitedesign.site_design.the_theme_this_site_uses_unreadable":
    "El tema que usa este sitio (“{unreadableTheme}”) falta o no se puede leer ahora, así que el sitio público no se puede mostrar con él. Aplique otro tema abajo; sus demás cambios se conservan.",
  "admin.sitedesign.site_design.version_version_what": "Versión {version}{what}",
  "admin.sitedesign.site_design.apply_theme": "Aplicar {theme}",
  "admin.sitedesign.site_design.this_theme": "este tema",
  "admin.sitedesign.site_design.the_accessibility_check_found_things_that":
    "La revisión de accesibilidad encontró cosas que pueden dificultar el uso del sitio con {chosen}:",
  "admin.sitedesign.site_design.the_public_site_now_uses_chosen":
    "El sitio público ahora usa {chosen}.",
  "admin.sitedesign.site_design.foreground_on_background_to_fixed_to":
    "{foreground} sobre {background}: {toFixed} a 1 (se necesita al menos {minimum} a 1)",
  "admin.sitedesign.site_design.too_little_contrast_on_label_of":
    "Muy poco contraste en {labelOf}: {value} a 1 (se necesita al menos {value2} a 1).",
  "admin.sitedesign.site_design.theme_role": "Tema: {role}",
  "admin.sitedesign.site_design.write_it_as_n_and_six":
    "Escríbalo como # y seis dígitos o letras de la a a la f.",
  "admin.sitedesign.site_design.the_theme_s": "El del tema",
  "admin.sitedesign.site_design.the_theme_s_use": "El del tema ({use})",
  "admin.sitedesign.site_design.its_own": "propio",
  "admin.sitedesign.site_design.the_theme_s_themes": "El del tema ({themes})",
  "admin.sitedesign.site_design.the_image_is_larger_than_2":
    "La imagen supera los 2 MB, el máximo para un logotipo. Guarde una copia más pequeña e intente de nuevo.",
  "admin.sitedesign.site_design.your_organization_has_used_all_its":
    "Su organización usó todo su espacio para archivos.",
  "admin.sitedesign.site_design.the_server_is_running_out_of":
    "El servidor se está quedando sin espacio en disco. Consulte a quien administra Oculus.",
  "admin.sitedesign.site_design.the_file_is_empty": "El archivo está vacío.",
  "admin.sitedesign.site_design.this_server_isn_t_set_up":
    "Este servidor no está configurado para guardar archivos.",
  "admin.sitedesign.site_design.logo_saved": "Logotipo guardado.",
  "admin.sitedesign.site_design.description_saved": "Descripción guardada.",
  "admin.sitedesign.site_design.logo_taken_off_the_site_s":
    "Logotipo quitado. En su lugar se muestra el nombre del sitio.",
  "admin.sitedesign.site_design.take_the_logo_off_the_public":
    "¿Quitar el logotipo del sitio público? En su lugar se mostrará el nombre del sitio.",
  "admin.sitedesign.site_design.yes_take_it_off": "Sí, quitarlo",
  "admin.sitedesign.site_design.keep_the_logo": "Conservar el logotipo",
  "admin.sitedesign.site_design.description_description": "Descripción: {description}",
  "admin.sitedesign.starter_themes.more_themes": "Más temas",
  "admin.sitedesign.starter_themes.themes_that_come_with_oculus":
    "Temas que vienen con Oculus y todavía no están instalados. Al instalar uno, todos los sitios pueden elegirlo; nada cambia en un sitio hasta que sus administradores lo elijan.",
  "admin.sitedesign.starter_themes.to_install_a_theme": "Para instalar un tema",
  "admin.sitedesign.starter_themes.n_themes_are_installed_sites_can":
    "{n, plural, one {# tema está instalado} other {# temas están instalados}}. Los sitios ya pueden elegirlos.",
  "admin.sitedesign.starter_themes.install_all_count_number_themes":
    "Instalar los {count, number} temas",
  "admin.sitedesign.starter_themes.starter_is_installed_sites_can_choose":
    "{starter} está instalado. Los sitios ya pueden elegirlo.",
  "admin.sitedesign.starter_themes.install_starter": "Instalar {starter}",
  "admin.sitedesign.types.page_background": "Fondo de la página",
  "admin.sitedesign.types.card_and_panel_background": "Fondo de tarjetas y paneles",
  "admin.sitedesign.types.body_text": "Texto principal",
  "admin.sitedesign.types.headings": "Encabezados",
  "admin.sitedesign.types.quiet_text_captions_dates": "Texto discreto (pies de foto, fechas)",
  "admin.sitedesign.types.accent_buttons_current_page": "Color de acento (botones, página actual)",
  "admin.sitedesign.types.text_on_the_accent": "Texto sobre el color de acento",
  "admin.sitedesign.types.highlight": "Resaltado",
  "admin.sitedesign.types.links": "Enlaces",
  "admin.sitedesign.types.borders": "Bordes",
  "admin.sitedesign.types.search_box_and_field_borders":
    "Bordes del cuadro de búsqueda y de los campos",
  "admin.sitedesign.types.search_box_and_field_background":
    "Fondo del cuadro de búsqueda y de los campos",
  "admin.sitedesign.types.header_background": "Fondo del encabezado",
  "admin.sitedesign.types.header_text_and_menu": "Texto y menú del encabezado",
  "admin.sitedesign.types.site_name_in_the_header": "Nombre del sitio en el encabezado",
  "admin.sitedesign.types.footer_background": "Fondo del pie de página",
  "admin.sitedesign.types.footer_text": "Texto del pie de página",
  "admin.sitedesign.types.image_placeholder_background": "Fondo del marcador de imagen",
  "admin.sitedesign.types.image_placeholder_text": "Texto del marcador de imagen",
  "admin.sitedesign.types.the_reader_s_own_plain_font": "La letra simple propia del lector",
  "admin.sitedesign.types.the_reader_s_own_serif_font": "La letra con serifa propia del lector",
  "admin.sitedesign.types.the_reader_s_own_fixed_width": "La letra de ancho fijo propia del lector",
  "admin.sitedesign.types.headings_font": "Letra de los encabezados",
  "admin.sitedesign.types.body_text_font": "Letra del texto principal",
  "admin.sitedesign.types.fixed_width_font_identifiers_codes":
    "Letra de ancho fijo (identificadores, códigos)",
  "admin.sitedesign.types.an_item_s_page": "La página de un objeto",
  "admin.sitedesign.types.a_collection_s_page": "La página de una colección",
  "admin.sitedesign.types.a_finding_aid": "Un instrumento de descripción",
  "admin.sitedesign.types.search_and_browse_results": "Resultados de búsqueda y exploración",
  "admin.sitedesign.types.a_person_s_group_s_or": "La página de una persona, un grupo o un lugar",
  "admin.sitedesign.types.page_not_found": "Página no encontrada",
  "admin.sitedesign.types.restricted_site": "Sitio restringido",
  "admin.sitedesign.types.site_password": "Contraseña del sitio",
  "admin.sitedesign.types.pictures_beside_the_details": "Imágenes al lado de los detalles",
  "admin.sitedesign.types.pictures_above_the_details": "Imágenes encima de los detalles",
  "admin.sitedesign.types.a_list": "Una lista",
  "admin.sitedesign.types.a_grid_of_pictures": "Una cuadrícula de imágenes",
  "admin.sitedesign.types.a_tree_you_can_open_and": "Un árbol que se puede abrir y cerrar",
  "admin.sitedesign.types.a_plain_outline": "Un esquema simple",
  "admin.sitedesign.types.research_view_first_a_table_with":
    "Primero la vista de investigación (una tabla con filtros)",
  "admin.sitedesign.types.standard": "Estándar",
  "admin.sitedesign.types.privacy": "Privacidad",
  "admin.sitedesign.types.privacy_notice": "Aviso de privacidad",
  "admin.sitedesign.types.terms_of_use": "Términos de uso",
  "admin.sitedesign.types.accessibility": "Accesibilidad",
  "admin.sitedesign.types.accessibility_statement": "Declaración de accesibilidad",
  "admin.sitedesign.legal_starters.feature_password":
    "Una contraseña para visitantes (el acceso público del sitio es Contraseña)",
  "admin.sitedesign.legal_starters.feature_popups":
    "Ventanas emergentes que los visitantes cierran",
  "admin.sitedesign.legal_starters.feature_maps": "Mapas",
  "admin.sitedesign.legal_starters.feature_deedform":
    "El formulario en línea de escritura de donación",
  "admin.sitedesign.legal_starters.feature_forms":
    "Un formulario de contacto, de solicitud de investigación o de ofrecimiento de donación, o mensajes sobre un objeto («¿Sabe más sobre este objeto?», en todas las páginas públicas de objetos)",
  "admin.sitesettings.rights_choices_section.rights_choices": "Opciones de derechos",
  "admin.sitesettings.rights_choices_section.the_rights_statements_and_licenses":
    "Las declaraciones de derechos y licencias que los editores de este sitio pueden elegir para un registro. Desmarque las que este sitio no usa. Los registros que ya tengan una que usted oculte la conservan.",
  "admin.sitesettings.rights_choices_section.leave_at_least_one_ticked":
    "Deje al menos una marcada, para que los editores tengan algo que elegir.",
  "admin.sitesettings.rights_choices_section.saved_editors_see_the_new":
    "Guardado. Los editores ven la lista nueva de inmediato.",
  "admin.sitesettings.rights_choices_section.save_rights_choices": "Guardar opciones de derechos",
  "admin.sitesettings.rights_choices_section.creative_commons": "Creative Commons",
  "admin.sitesettings.languages.title": "Idiomas",
  "admin.sitesettings.languages.help":
    "Los idiomas que el sitio público ofrece a sus visitantes. Los visitantes ven el que eligen con los enlaces de idioma del sitio; si no, el de su navegador; si no, el predeterminado. Los registros se muestran tal como se catalogaron, nunca con traducción automática.",
  "admin.sitesettings.languages.offered": "Idiomas ofrecidos",
  "admin.sitesettings.languages.awaiting_review":
    "Sus textos aún esperan la revisión de una persona que domine el idioma, así que todavía no se ofrece a los visitantes.",
  "admin.sitesettings.languages.default": "Idioma predeterminado",
  "admin.sitesettings.languages.tick_one": "Marque al menos un idioma.",
  "admin.sitesettings.languages.save": "Guardar idiomas",
  "audit.site_languages": "Cambió los idiomas de {site}: {offered}; {language} como predeterminado",
  "admin.sitesettings.site_settings.settings_for_this_site_alone":
    "Configuración solo para este sitio. Al cambiarla se le pide de nuevo la contraseña si inició sesión hace un rato.",
  "admin.sitesettings.site_settings.only_this_site_s_managers":
    "Solo los administradores de este sitio y los administradores del sistema pueden cambiar su configuración.",
  "admin.sitesettings.site_settings.loading": "Cargando…",
  "admin.sitesettings.site_settings.footer": "Pie de página",
  "admin.sitesettings.site_settings.saved_visitors_see_the_change":
    "Guardado. Los visitantes ven el cambio de inmediato.",
  "admin.sitesettings.site_settings.save_footer": "Guardar pie de página",
  "admin.sitesettings.site_settings.who_can_see_the_public": "Quién puede ver el sitio público",
  "admin.sitesettings.site_settings.public_access": "Acceso público",
  "admin.sitesettings.site_settings.this_site_has_no_password":
    "Este sitio todavía no tiene contraseña, así que los visitantes lo encontrarán cerrado. Un administrador del sistema establece la contraseña en Configuración del sistema, Sitios.",
  "admin.sitesettings.site_settings.save": "Guardar",
  "admin.sitesettings.site_settings.open": "Abierto",
  "admin.sitesettings.site_settings.anyone_can_see_the_site_s":
    "Cualquiera puede ver las páginas públicas del sitio.",
  "admin.sitesettings.site_settings.password": "Contraseña",
  "admin.sitesettings.site_settings.visitors_enter_the_site_s_password":
    "Los visitantes ingresan primero la contraseña del sitio. Désela solo a las personas que deban ver el sitio.",
  "admin.sitesettings.site_settings.restricted": "Restringido",
  "admin.sitesettings.site_settings.closed_to_the_public_every_page":
    "Cerrado al público. Todas las páginas dicen que el sitio está restringido y nada más.",
  "admin.sitesettings.site_settings.site_settings_what": "Configuración del sitio{what}",
  "admin.sitesettings.site_settings.a_small_line_at_the_end":
    "Una línea pequeña al final del pie de todas las páginas públicas, con un enlace al proyecto Oculus en GitHub. Los navegadores de los visitantes no descargan nada de GitHub a menos que sigan el enlace.",
  "admin.sitesettings.site_settings.show_powered_by_oculus_in_the":
    "Mostrar «Con tecnología de Oculus» en el pie de página",
  "admin.sitesettings.site_settings.for_changes_to_who_may_see":
    "Para cambios sobre quién puede ver este sitio",
  "admin.storage.boxes.back_to_storage": "Volver al Depósito",
  "admin.storage.boxes.all_containers": "Todos los contenedores",
  "admin.storage.boxes.change_many_boxes_at_once":
    "Cambie muchas cajas a la vez, combine una caja con otra o descargue la lista.",
  "admin.storage.boxes.loading": "Cargando…",
  "admin.storage.boxes.no_containers_yet_add_them":
    "Todavía no hay contenedores. Agréguelos en la pantalla Depósito.",
  "admin.storage.boxes.download_the_list_csv": "Descargar la lista (CSV)",
  "admin.storage.boxes.pick": "Elegir",
  "admin.storage.boxes.container": "Contenedor",
  "admin.storage.boxes.type": "Tipo",
  "admin.storage.boxes.indicator": "Indicador",
  "admin.storage.boxes.barcode": "Código de barras",
  "admin.storage.boxes.profile": "Perfil",
  "admin.storage.boxes.what_to_change": "Qué cambiar",
  "admin.storage.boxes.container_profile": "Perfil de contenedor",
  "admin.storage.boxes.move_them_to": "Trasladarlos a",
  "admin.storage.boxes.everything_in_them_moves_with":
    "Todo lo que contienen se traslada con ellos.",
  "admin.storage.boxes.container_type": "Tipo de contenedor",
  "admin.storage.boxes.change_them": "Cambiarlos",
  "admin.storage.boxes.each_one_s_name_where":
    "El nombre de cada uno, dónde está, su perfil de contenedor y su código de barras.",
  "admin.storage.boxes.merge_one_container_into_another": "Combinar un contenedor con otro",
  "admin.storage.boxes.empty_this_one": "Vaciar este",
  "admin.storage.boxes.into_this_one": "Dentro de este",
  "admin.storage.boxes.day_of_the_merge": "Día de la combinación",
  "admin.storage.boxes.yyyy_mm_dd_its_records":
    "YYYY-MM-DD. Sus registros conservan sus carpetas; la caja vaciada se mantiene, para que su historial quede completo.",
  "admin.storage.boxes.merge": "Combinar",
  "admin.storage.boxes.pick_the_containers_to_change_first":
    "Elija primero los contenedores que va a cambiar.",
  "admin.storage.boxes.choose_where_they_go": "Elija adónde van.",
  "admin.storage.boxes.changed_n_containers":
    "Se cambiaron: {changes, plural, one {# contenedor} other {# contenedores}}.",
  "admin.storage.boxes.choose_both_containers_and_the_day":
    "Elija los dos contenedores y el día de la combinación (YYYY-MM-DD).",
  "admin.storage.boxes.moved_n_records_and_n_folders":
    "Se trasladaron {moved, plural, one {# registro} other {# registros}} y {rehoused, plural, one {# carpeta} other {# carpetas}}.",
  "admin.storage.boxes.pick_path": "Elegir {path}",
  "admin.storage.boxes.change_the_n_picked_containers":
    "Cambiar {picked, plural, one {# contenedor elegido} other {# contenedores elegidos}}",
  "admin.storage.boxes.their_container_profile": "Su perfil de contenedor",
  "admin.storage.boxes.where_they_are": "Dónde están",
  "admin.storage.boxes.their_container_type": "Su tipo de contenedor",
  "admin.storage.boxes.none": "Ninguno",
  "admin.storage.boxes.print_labels_for_the_n_picked":
    "Imprimir etiquetas para {picked, plural, one {# contenedor elegido} other {# contenedores elegidos}}",
  "admin.storage.boxes.container_labels": "etiquetas de contenedores",
  "admin.storage.container.find_a_container": "Buscar un contenedor",
  "admin.storage.container.find_a_container_by_barcode":
    "Buscar un contenedor por código de barras",
  "admin.storage.container.scan_the_label_or_type":
    "Escanee la etiqueta, o escriba el código y presione Enter.",
  "admin.storage.container.find": "Buscar",
  "admin.storage.container.back_to_storage": "Volver al Depósito",
  "admin.storage.container.there_is_no_such_place": "Ese lugar no existe.",
  "admin.storage.container.loading": "Cargando…",
  "admin.storage.container.inside_it": "Dentro",
  "admin.storage.container.records_in_it": "Registros que contiene",
  "admin.storage.container.show": "Mostrar",
  "admin.storage.container.no_records_you_can_see": "No hay aquí registros que usted pueda ver.",
  "admin.storage.container.record": "Registro",
  "admin.storage.container.folder_or_position": "Carpeta o posición",
  "admin.storage.container.where": "Dónde",
  "admin.storage.container.print_a_label_for_this": "Imprimir una etiqueta para este lugar",
  "admin.storage.container.its_name_where_it_is":
    "Su nombre, dónde está, su perfil de contenedor y su código de barras.",
  "admin.storage.container.print_labels_for_the_records":
    "Imprimir etiquetas para los registros de la lista anterior",
  "admin.storage.container.each_record_s_id_number":
    "El número de identificación de cada registro (también como código de barras), su título y dónde le corresponde estar.",
  "admin.storage.container.no_container_has_the_barcode_code":
    "Ningún contenedor tiene el código de barras {code}.",
  "admin.storage.container.container_type": "Tipo de contenedor",
  "admin.storage.container.indicator": "Indicador",
  "admin.storage.container.barcode": "Código de barras",
  "admin.storage.container.container_profile": "Perfil de contenedor",
  "admin.storage.container.staff_note": "Nota del personal",
  "admin.storage.container.only_what_sits_directly_in_it": "Solo lo que está directamente dentro",
  "admin.storage.container.also_what_is_in_the_places":
    "También lo que está en los lugares de su interior",
  "admin.storage.container.records_in_location": "Registros en {location}",
  "admin.storage.container.a_record": "Un registro",
  "admin.storage.container.label_location": "etiqueta de {location}",
  "admin.storage.container.labels_location": "etiquetas de {location}",
  "admin.storage.labels.label_stock": "Papel de etiquetas",
  "admin.storage.labels.start_at_label": "Empezar en la etiqueta",
  "admin.storage.labels.avery_5160_30_a_sheet_1": 'Avery 5160: 30 por hoja, 1" x 2⅝"',
  "admin.storage.labels.avery_5163_10_a_sheet_2": 'Avery 5163: 10 por hoja, 2" x 4"',
  "admin.storage.labels.avery_5164_6_a_sheet_3": 'Avery 5164: 6 por hoja, 3⅓" x 4"',
  "admin.storage.labels.start_at_a_label_from_1": "Empiece en una etiqueta del 1 al {perSheet}.",
  "admin.storage.labels.choose_something_to_label_first": "Primero elija algo que etiquetar.",
  "admin.storage.labels.at_most_max_labels_labels_at":
    "Máximo {MAX_LABELS} etiquetas a la vez. Elija menos.",
  "admin.storage.labels.1_is_the_top_left_counting":
    "1 es la de arriba a la izquierda; se cuenta de lado a lado y luego hacia abajo (de 1 a {perSheet}), para poder terminar una hoja ya usada en parte.",
  "admin.storage.labels.download_n_labels_pdf":
    "{count, plural, one {Descargar la etiqueta (PDF)} other {Descargar # etiquetas (PDF)}}",
  "admin.storage.shelf_report.back_to_storage": "Volver al depósito",
  "admin.storage.shelf_report.shelf_report": "Informe de estantes",
  "admin.storage.shelf_report.the_boxes_and_other_containers":
    "Las cajas y otros contenedores de cada estante, y el espacio que ocupan sus perfiles (medidas interiores). Las carpetas dentro de una caja cuentan con la caja.",
  "admin.storage.shelf_report.loading": "Cargando…",
  "admin.storage.shelf_report.no_containers_are_on_any":
    "Todavía no hay contenedores en ningún estante.",
  "admin.storage.shelf_report.containers_on_each_shelf": "Contenedores en cada estante",
  "admin.storage.shelf_report.shelf_or_place": "Estante o lugar",
  "admin.storage.shelf_report.containers": "Contenedores",
  "admin.storage.shelf_report.without_a_profile": "Sin perfil",
  "admin.storage.shelf_report.space_taken_cubic_feet": "Espacio ocupado (pies cúbicos)",
  "admin.storage.shelf_report.or_more": " o más",
  "admin.storage.storage.storage": "Depósito",
  "admin.storage.storage.rooms_shelves_and_the_boxes":
    "Salas, estantes y las cajas y carpetas que hay en ellos. Al mover una caja se mueve todo su contenido. Solo el personal ve esto.",
  "admin.storage.storage.loading": "Cargando…",
  "admin.storage.storage.locations": "Ubicaciones",
  "admin.storage.storage.no_rooms_or_shelves_yet": "Todavía no hay salas ni estantes.",
  "admin.storage.storage.add_a_room_or_outside": "Agregar una sala o un lugar externo",
  "admin.storage.storage.kind": "Clase",
  "admin.storage.storage.name": "Nombre",
  "admin.storage.storage.level": "Nivel",
  "admin.storage.storage.can_it_be_moved_as":
    "¿Se puede mover como una sola pieza (una caja, una carpeta, un cajón)?",
  "admin.storage.storage.container_type": "Tipo de contenedor",
  "admin.storage.storage.indicator": "Indicador",
  "admin.storage.storage.the_number_or_letter_on":
    "El número o la letra que lleva, como 12 para la Caja 12.",
  "admin.storage.storage.barcode": "Código de barras",
  "admin.storage.storage.letters_and_digits_with_or":
    "Letras y dígitos, con . _ o - entre ellos. No puede haber dos contenedores con el mismo.",
  "admin.storage.storage.container_profile": "Perfil de contenedor",
  "admin.storage.storage.staff_note": "Nota del personal",
  "admin.storage.storage.save": "Guardar",
  "admin.storage.storage.cancel": "Cancelar",
  "admin.storage.storage.container_profiles": "Perfiles de contenedor",
  "admin.storage.storage.no_container_profiles_yet": "Todavía no hay perfiles de contenedor.",
  "admin.storage.storage.inside_size_width_x_height":
    "Tamaño interior (ancho x alto x profundidad)",
  "admin.storage.storage.change": "Cambiar",
  "admin.storage.storage.add_a_container_profile": "Agregar un perfil de contenedor",
  "admin.storage.storage.a_new_container_profile": "Un nuevo perfil de contenedor",
  "admin.storage.storage.for_example_hollinger_15_x": "Por ejemplo, Hollinger 15 x 10 x 5.",
  "admin.storage.storage.inside_width": "Ancho interior",
  "admin.storage.storage.inside_height": "Alto interior",
  "admin.storage.storage.inside_depth": "Profundidad interior",
  "admin.storage.storage.measured_in": "Medido en",
  "admin.storage.storage.you_may_not_change_storage": "No tiene permiso para cambiar el depósito.",
  "admin.storage.storage.someone_else_saved_this_since_you":
    "Otra persona guardó esto después de que usted lo abrió. Vuelva a cargar e intente de nuevo.",
  "admin.storage.storage.on_display": "En exhibición",
  "admin.storage.storage.outside_the_organization": "Fuera de la organización",
  "admin.storage.storage.barcode_barcode": "código de barras {barcode}",
  "admin.storage.storage.add_inside": "Agregar dentro",
  "admin.storage.storage.change_existing": "Cambiar {existing}",
  "admin.storage.storage.a_new_room_or_outside_place": "Una nueva sala o un lugar externo",
  "admin.storage.storage.a_new_place_inside_parent": "Un nuevo lugar dentro de {parent}",
  "admin.storage.storage.no_it_stays_put": "No, permanece fijo",
  "admin.storage.storage.yes_it_is_a_container": "Sí, es un contenedor",
  "admin.storage.storage.for_example_container_types": "Por ejemplo, {CONTAINER_TYPES}.",
  "admin.storage.storage.none": "Ninguno",
  "admin.storage.storage.sizes_of_box_you_use_measured":
    "Tamaños de las cajas que usa, medidos por dentro. Los usan el informe de estantes y «calcular extensión».",
  "admin.storage.storage.give_the_width_height_and_depth":
    "Indique el ancho, el alto y la profundidad en números.",
  "admin.storage.storage.change_name": "Cambiar {name}",
  "admin.storage.storage.inches": "Pulgadas",
  "admin.storage.storage.centimetres": "Centímetros",
  "admin.storage.storage_nav.storage": "Depósito",
  "admin.storage.storage_nav.rooms_shelves_and_boxes": "Salas, estantes y cajas",
  "admin.storage.storage_nav.shelf_report": "Informe de estantes",
  "admin.storage.storage_nav.all_containers": "Todos los contenedores",
  "admin.storage.storage_panel.place_in_boxes_from_the":
    "Colocar en cajas a partir del texto de ubicación de almacenamiento",
  "admin.storage.storage_panel.on_which_shelf_or_place": "En qué estante o lugar",
  "admin.storage.storage_panel.day_they_were_placed": "Día en que se colocaron",
  "admin.storage.storage_panel.yyyy_mm_dd": "YYYY-MM-DD",
  "admin.storage.storage_panel.check": "Comprobar",
  "admin.storage.storage_panel.do_it": "Hacerlo",
  "admin.storage.storage_panel.new_containers": "Contenedores nuevos",
  "admin.storage.storage_panel.left_for_you_to_place": "Quedan para que usted los coloque:",
  "admin.storage.storage_panel.not_placed": "Sin colocar",
  "admin.storage.storage_panel.a_record": "Un registro",
  "admin.storage.storage_panel.storage": "Depósito",
  "admin.storage.storage_panel.no_location_recorded_yet":
    "Todavía no se ha registrado ninguna ubicación.",
  "admin.storage.storage_panel.away_from_its_usual_place": " (fuera de su lugar habitual)",
  "admin.storage.storage_panel.calculate_extent": "Calcular extensión",
  "admin.storage.storage_panel.none_of_this_or_what":
    "Nada de esto ni de lo archivado bajo ello está todavía en un contenedor.",
  "admin.storage.storage_panel.the_text_isn_t_a_list":
    'el texto no es una lista como "Box 1; Folder 2"',
  "admin.storage.storage_panel.two_containers_there_match":
    "hay dos contenedores allí que coinciden",
  "admin.storage.storage_panel.it_already_has_a_location": "ya tiene una ubicación",
  "admin.storage.storage_panel.there_are_no_more_storage_levels":
    "no hay más niveles de almacenamiento por debajo",
  "admin.storage.storage_panel.a_place_there_already_has_that": "un lugar allí ya tiene ese nombre",
  "admin.storage.storage_panel.too_many_new_containers_at_once":
    "demasiados contenedores nuevos a la vez",
  "admin.storage.storage_panel.for_this_record_and_everything_filed":
    "Para este registro y todo lo archivado bajo él: un texto como «Box 1; Folder 2» en la ubicación de almacenamiento se convierte en contenedores en el lugar que elija. Los registros que ya tienen ubicación no se modifican.",
  "admin.storage.storage_panel.link_what_since_since_what2": "{link}{what} desde {since}{what2}",
  "admin.storage.storage_panel.not_in_containers_of_the_records":
    "{notInContainers} de los registros no están en un contenedor.",
  "admin.storage.storage_panel.draft_extent_name_copy_it_into":
    "Borrador de extensión: {name}. Cópielo en el campo de extensión si es correcto.{what}",
  "admin.storage.storage_panel.made_and_placed":
    "Listo: se {made, plural, one {creó # contenedor} other {crearon # contenedores}} y se {placed, plural, one {colocó # registro} other {colocaron # registros}}.",
  "admin.storage.storage_panel.would_make_and_place":
    "Se {made, plural, one {crearía # contenedor} other {crearían # contenedores}} y se {placed, plural, one {colocaría # registro} other {colocarían # registros}}.",
  "admin.storage.queries.you_can_t_see_storage_you":
    "No puede ver el depósito: necesita permiso para ver registros en un sitio.",
  "admin.storage.queries.box": "Caja",
  "admin.storage.queries.folder": "Carpeta",
  "admin.storage.queries.oversize_folder": "Carpeta de gran formato",
  "admin.storage.queries.map_drawer": "Planero",
  "admin.storage.queries.shelf": "Estante",
  "admin.storage.box_list.container": "Contenedor",
  "admin.storage.box_list.where": "Dónde",
  "admin.storage.box_list.type": "Tipo",
  "admin.storage.box_list.indicator": "Indicador",
  "admin.storage.box_list.barcode": "Código de barras",
  "admin.storage.box_list.profile": "Perfil",
  "admin.submissions.submissions.what_visitors_sent_through_the":
    "Lo que los visitantes enviaron mediante los formularios de las páginas de este sitio. Sus nombres, direcciones y mensajes son personales: solo se muestran aquí, a los administradores del sitio.",
  "admin.submissions.submissions.only_this_site_s_managers":
    "Solo los administradores de este sitio y los administradores del sistema pueden leer sus envíos.",
  "admin.submissions.submissions.which_submissions": "Qué envíos",
  "admin.submissions.submissions.loading": "Cargando…",
  "admin.submissions.submissions.nothing_new_submissions_arrive_here":
    "Nada nuevo. Los envíos llegan aquí cuando los visitantes mandan un formulario.",
  "admin.submissions.submissions.none_here": "No hay ninguno aquí.",
  "admin.submissions.submissions.this_submission_can_t_be":
    "Este envío no se puede mostrar: lo que se almacenó ya no pasa la comprobación.",
  "admin.submissions.submissions.name": "Nombre",
  "admin.submissions.submissions.email": "Correo electrónico",
  "admin.submissions.submissions.phone": "Teléfono",
  "admin.submissions.submissions.mark_as_read": "Marcar como leído",
  "admin.submissions.submissions.archive": "Archivar",
  "admin.submissions.submissions.mark_as_new": "Marcar como nuevo",
  "admin.submissions.submissions.contact_form": "Formulario de contacto",
  "admin.submissions.submissions.research_request": "Solicitud de investigación",
  "admin.submissions.submissions.donation_offer": "Ofrecimiento de donación",
  "admin.submissions.submissions.message": "Mensaje",
  "admin.submissions.submissions.what_they_are_researching": "Qué están investigando",
  "admin.submissions.submissions.what_they_would_like_to_know": "Qué les gustaría saber o ver",
  "admin.submissions.submissions.records_or_collections_they_already_know":
    "Registros o colecciones que ya conocen",
  "admin.submissions.submissions.what_they_would_like_to_offer": "Qué les gustaría ofrecer",
  "admin.submissions.submissions.how_they_came_to_have_them": "Cómo llegaron a tenerlos",
  "admin.submissions.submissions.new": "Nuevo",
  "admin.submissions.submissions.read": "Leído",
  "admin.submissions.submissions.archived": "Archivado",
  "admin.submissions.submissions.all": "Todos",
  "admin.submissions.submissions.public_submissions_what": "Envíos del público{what}",
  "admin.submissions.submissions.marked_as_new": "Marcado como nuevo.",
  "admin.submissions.submissions.marked_as_read": "Marcado como leído.",
  "admin.submissions.submissions.archived_2": "Archivado.",
  "admin.submissions.submissions.form": "Formulario",
  "admin.submissions.submissions.a_visitor": "un visitante",
  "admin.submissions.submissions.kind_from_answers_status": "{kind} de {answers}: {status}",
  "admin.submissions.submissions.received_received_at": "Recibido {receivedAt}",
  "admin.wizard.add_person.surname_or_the_one_name":
    "Apellido, o el único nombre por el que se le conocía",
  "admin.wizard.add_person.name": "Nombre",
  "admin.wizard.add_person.forenames": "Nombres de pila",
  "admin.wizard.add_person.title_or_epithet_if_any": "Título o epíteto, si lo hay",
  "admin.wizard.add_person.jr_captain_dr": "Jr., Captain, Dr.",
  "admin.wizard.add_person.subordinate_units_if_any": "Unidades subordinadas, si las hay",
  "admin.wizard.add_person.one_per_line_from_the": "Una por línea, de la más alta hacia abajo.",
  "admin.wizard.add_person.place_if_it_tells_them": "Lugar, si sirve para distinguirlos",
  "admin.wizard.add_person.dates_in_the_name_if": "Fechas en el nombre, si las hay",
  "admin.wizard.add_person.leave_out_a_living_person":
    "Omita la fecha de nacimiento de una persona viva: el nombre es público una vez publicado.",
  "admin.wizard.add_person.type_the_name_to_see": "Escriba el nombre para ver cómo se leerá.",
  "admin.wizard.add_person.loading": "Cargando…",
  "admin.wizard.add_person.add_a_person": "Agregar una persona",
  "admin.wizard.add_person.your_role_on_this_site":
    "Su rol en este sitio no incluye crear registros.",
  "admin.wizard.add_person.a_person_family_or_organization":
    "Una persona, familia u organización que los registros pueden nombrar: como creador, donante o retratado en una fotografía. Una pregunta a la vez; puede detenerse y continuar más tarde.",
  "admin.wizard.add_person.who_is_it": "¿Quién es?",
  "admin.wizard.add_person.a_person": "Una persona",
  "admin.wizard.add_person.a_family": "Una familia",
  "admin.wizard.add_person.an_organization_a_business_a_church":
    "Una organización (una empresa, una iglesia, un club, una escuela)",
  "admin.wizard.add_person.is_this_a_person_a_family":
    "¿Es una persona, una familia o una organización?",
  "admin.wizard.add_person.it_decides_how_the_name_is":
    "Determina cómo se escribe el nombre y qué datos se piden.",
  "admin.wizard.add_person.what_is_the_name": "¿Cuál es el nombre?",
  "admin.wizard.add_person.the_name_is_written_in_the":
    "El nombre se escribe en el orden que usa la Biblioteca del Congreso, para que se ordene y coincida con otras colecciones. Es público una vez publicado el registro.",
  "admin.wizard.add_person.reads_name": "Se lee: {name}",
  "admin.wizard.add_person.there_is_no_template_for_people":
    "Todavía no hay una plantilla para personas, familias y organizaciones. Un administrador del sistema puede agregar una a partir del preajuste estándar «Person, family or organization» en Configuración, Plantillas.",
  "admin.wizard.add_person.wizards": "Asistentes",
  "admin.wizard.add_person.a_new_person": "Una nueva persona",
  "admin.wizard.add_person.save_and_add_another": "Guardar y agregar otra",
  "admin.wizard.unfinished_wizards.wizards": "Asistentes",
  "admin.wizard.unfinished_wizards.start_one": "Comenzar uno",
  "admin.wizard.unfinished_wizards.unfinished_wizards": "Asistentes sin terminar",
  "admin.wizard.unfinished_wizards.loading": "Cargando…",
  "admin.wizard.unfinished_wizards.none_wizards_you_stop_before":
    "Ninguno. Los asistentes que deje antes de guardar se conservan aquí.",
  "admin.wizard.unfinished_wizards.delete": "Eliminar",
  "admin.wizard.unfinished_wizards.item_records": "Registros de objetos",
  "admin.wizard.unfinished_wizards.guided_one_question_at_a_time":
    "Guiado, una pregunta a la vez, para {siteName}. Cada respuesta se guarda sobre la marcha, así que puede detenerse y continuar aquí más tarde. Solo usted ve sus asistentes sin terminar.",
  "admin.wizard.unfinished_wizards.label_a_wizard_no_longer_offered":
    "{label} (un asistente que ya no se ofrece)",
  "admin.wizard.unfinished_wizards.saved_updated_at": "guardado {updatedAt}",
  "admin.wizard.unfinished_wizards.delete_the_unfinished_wizard_label":
    "Eliminar el asistente sin terminar {label}",
  "admin.wizard.wizard.unfinished_wizards": "Asistentes sin terminar",
  "admin.wizard.wizard.loading": "Cargando…",
  "admin.wizard.wizard.open_it": "Abrirlo",
  "admin.wizard.wizard.start_another": "Comenzar otro",
  "admin.wizard.wizard.use_the_full_form_instead": "Usar el formulario completo",
  "admin.wizard.wizard.required": " (obligatorio)",
  "admin.wizard.wizard.back": "Atrás",
  "admin.wizard.wizard.not_sure": "No estoy seguro",
  "admin.wizard.wizard.back_to_the_review": "Volver a la revisión",
  "admin.wizard.wizard.next": "Siguiente",
  "admin.wizard.wizard.check_your_answers": "Revise sus respuestas",
  "admin.wizard.wizard.nothing_is_saved_as_a":
    "Nada se guarda como registro hasta que elija Guardar. Primero edite cualquier respuesta.",
  "admin.wizard.wizard.not_answered": "Sin respuesta",
  "admin.wizard.wizard.edit": "Editar",
  "admin.wizard.wizard.checking_for_possible_duplicates": "Buscando posibles duplicados…",
  "admin.wizard.wizard.a_record_with_a_similar": "Ya hay aquí un registro con un nombre similar:",
  "admin.wizard.wizard.records_with_similar_names_are":
    "Ya hay aquí registros con nombres similares:",
  "admin.wizard.wizard.save_as_a_draft_record": "Guardar como registro en borrador",
  "admin.wizard.wizard.that_unfinished_wizard_belongs_to_another":
    "Ese asistente sin terminar pertenece a otro asistente.",
  "admin.wizard.wizard.this_unfinished_wizard_couldn_t_be":
    "No se pudo abrir este asistente sin terminar. {loadProblem}",
  "admin.wizard.wizard.a_draft_record": "un registro en borrador",
  "admin.wizard.wizard.as_made_what": "como {madeWhat}",
  "admin.wizard.wizard.saved_title_what": "Se guardó {title}{what}.",
  "admin.wizard.wizard.title_done": "{title}: listo",
  "admin.wizard.wizard.step_number_of_total_number": "Paso {number} de {total, number}",
  "admin.wizard.wizard.standard_asks_for_this": "{standard} pide esto.",
  "admin.wizard.wizard.you_answered_not_sure_type_an":
    "Usted respondió «No estoy seguro». Escriba una respuesta y elija Siguiente para cambiarlo.",
  "admin.wizard.wizard.full_form_button_your_answers_are":
    "{fullFormButton} · Sus respuestas se guardan después de cada paso, así que puede detenerse y continuar más tarde desde {link}.",
  "admin.wizard.wizard.your_answers_couldn_t_be_saved":
    "Sus respuestas no se pudieron guardar para más tarde en este momento: siguen aquí. {keepProblem}",
  "admin.wizard.wizard.edit_name_of": "Editar: {nameOf}",
  "admin.wizard.wizard.still_needed_before_saving_needed_answer":
    "Todavía falta antes de guardar: {needed}. {count, plural, one {Respóndalo} other {Respóndalos}} con Editar, o conserve este asistente para más tarde.",
  "admin.wizard.wizard.i_checked_this_is_not_the":
    "Lo comprobé: no es lo mismo que ninguno de estos",
  "preservation.history.open": "Historial de {name}",
  "preservation.history.title": "Historial de preservación de {name}",
  "preservation.history.lead":
    "Lo que Oculus ha hecho con este archivo desde que se almacenó: su formato, los análisis antivirus y cada vez que se volvió a leer su copia almacenada y se comparó con la suma de verificación creada al subirlo. Se conserva cada comprobación que encontró un problema; de las que lo encontraron sin cambios, solo la última.",
  "preservation.history.premis": "Descargar como XML de PREMIS",
  "preservation.history.close": "Cerrar el historial",
  "preservation.history.unreadable": "No se pudo leer el historial: {problem}",
  "preservation.history.format_none": "Formato: todavía sin identificar.",
  "preservation.history.format":
    "Formato: {name} (ID de PRONOM {puid}; {risk, select, preferred {preferido} acceptable {aceptable} at_risk {en riesgo} other {no identificado}}), identificado el {when, date, medium}.",
  "preservation.history.fixity_none":
    "Su copia almacenada todavía no se ha vuelto a leer desde que se subió.",
  "preservation.history.fixity_ok":
    "Su copia almacenada se volvió a leer por última vez y se encontró sin cambios el {when, date, medium}.",
  "preservation.history.fixity_failed":
    "Su última comprobación, del {when, date, medium}, encontró que {failure, select, mismatch {su copia almacenada ha cambiado} missing {falta su copia almacenada} other {no se pudo leer su copia almacenada}}.",
  "preservation.history.checksum": "Suma de verificación SHA-256:",
  "preservation.history.second_ok":
    "Su copia en la segunda ubicación de almacenamiento se comprobó o creó por última vez, y se encontró sin cambios, el {when, date, medium}.",
  "preservation.history.second_failed":
    "{failure, select, missing {Se encontró que faltaba su copia en la segunda ubicación de almacenamiento el {when, date, medium}; la tarea en segundo plano la vuelve a copiar allí mientras la copia de la carpeta de archivos no esté fallando.} mismatch {Su copia en la segunda ubicación de almacenamiento había cambiado cuando se comprobó el {when, date, medium}.} other {No se pudo leer su copia en la segunda ubicación de almacenamiento cuando se comprobó el {when, date, medium}.}}",
  "preservation.fixity.second_title": "Segunda ubicación de almacenamiento",
  "preservation.fixity.second_not_set":
    "No hay una segunda ubicación de almacenamiento configurada, así que cada archivo almacenado tiene una sola copia, en este servidor: la falla de un disco podría hacer que se pierdan todos. Pida a quien administra el servidor que configure OCULUS_SECOND_COPY_DIR con una carpeta vacía en otro disco, un recurso compartido de red o un depósito de almacenamiento montado como carpeta, o bien OCULUS_SECOND_COPY_BUCKET con un bucket compatible con S3 donde no se pueda montar nada. Oculus copiará entonces allí cada archivo almacenado y comprobará esas copias en el mismo ciclo.",
  "preservation.fixity.second_problem":
    "Hay una segunda ubicación de almacenamiento configurada, pero no se puede usar, así que no se están haciendo segundas copias: {problem, select, folder_missing {su carpeta no existe (si está en otro disco o en un recurso compartido, puede que no esté montada).} folder_lost {perdió la marca de Oculus aunque hay copias registradas allí (puede que su disco no esté montado).} folder_not_ours {contiene otros archivos; Oculus solo llena una carpeta vacía.} folder_shared {está marcada como de otra instalación de Oculus.} folder_same_disk {es una carpeta vacía en el mismo disco que la carpeta de archivos, a menudo un disco que no está montado.} folder_stalled {no respondió a tiempo (puede que un recurso compartido de red o un disco haya dejado de responder).} bucket_refused {su bucket rechazó la clave de acceso.} bucket_missing {su bucket no existe en esa dirección.} bucket_unreachable {no se pudo acceder a su bucket.} bucket_stalled {su bucket no respondió a tiempo.} bucket_lost {su bucket perdió la marca de Oculus aunque hay copias registradas allí.} bucket_not_ours {su bucket contiene otros archivos; Oculus solo llena uno vacío.} bucket_shared {su bucket está marcado como de otra instalación de Oculus.} bucket_both_set {están configurados una carpeta y un bucket; configure solo uno.} bucket_bad_region {la región de su bucket es incorrecta.} other {su carpeta o bucket no es uno que Oculus pueda usar.}} Configuración del sistema › Health indica cómo solucionarlo.",
  "preservation.fixity.second_same_disk":
    "La segunda ubicación de almacenamiento está en el mismo disco que la carpeta de archivos: sus copias protegen contra un archivo alterado, no contra la falla de un disco.",
  "preservation.fixity.second_ready":
    "La tarea en segundo plano copia cada archivo almacenado a la segunda ubicación de almacenamiento y comprueba esas copias en el mismo ciclo. Los totales de abajo indican cuánto ha avanzado.",
  "preservation.fixity.second_copied":
    "{count, plural, one {# archivo copiado allí y encontrado sin cambios.} other {# archivos copiados allí y encontrados sin cambios.}}",
  "preservation.fixity.second_waiting":
    "{count, plural, one {# archivo en espera de ser copiado.} other {# archivos en espera de ser copiados.}}",
  "preservation.fixity.second_failing":
    "{count, plural, one {# archivo cuya segunda copia no pasó su última comprobación.} other {# archivos cuya segunda copia no pasó su última comprobación.}}",
  "preservation.fixity.where":
    "{location, select, second {Segunda ubicación:} other {Carpeta de archivos:}}",
  "preservation.fixity.other_copy":
    "{other, select, ok {La otra copia se encontró sin cambios por última vez el {ok, date, medium}.} mismatch {La otra copia también ha cambiado.} missing {La otra copia también falta.} unreadable {Tampoco se pudo leer la otra copia.} other {No se conoce ninguna otra copia.}}",
  "preservation.fixity.repair_second":
    "Cuando la otra copia se haya encontrado sin cambios la última vez, elija Reponer desde la otra copia: Oculus primero vuelve a leer esa copia y la escribe sobre la dañada solo si sigue sin cambios. Oculus nunca hace esto por sí solo; una segunda copia que falte la vuelve a copiar allí la tarea en segundo plano. Un archivo de más de 1 GB se repone a mano (la segunda ubicación mantiene la estructura de la carpeta de archivos).",
  "preservation.fixity.repair_button": "Reponer desde la otra copia",
  "preservation.fixity.repair_confirm_title": "¿Reponer esta copia a partir de la otra?",
  "preservation.fixity.repair_confirm":
    "{location, select, second {La copia de {name} en la segunda ubicación se reemplazará por la copia de la carpeta de archivos.} other {La copia de {name} en la carpeta de archivos se reemplazará por la copia de la segunda ubicación.}} La otra copia se vuelve a leer primero; si también ha cambiado, no se escribe nada. Esto no se puede deshacer.",
  "preservation.fixity.repair_confirm_label": "Reponerla",
  "preservation.fixity.repair_reauth": "Para reponer una copia dañada",
  "preservation.fixity.repaired":
    "{location, select, second {La copia de la segunda ubicación} other {La copia de la carpeta de archivos}} de {name} se repuso desde la otra copia, que se volvió a leer y se encontró sin cambios.",
  "preservation.fixity.repair_refused": "No se repuso: {problem}",
  "preservation.bags.title": "Bolsas (BagIt)",
  "preservation.bags.lead":
    "Una bolsa es un solo archivo que contiene registros, sus archivos y su historial de preservación en el formato BagIt (RFC 8493), con dos sumas de verificación para cada archivo, para una copia fuera del sitio o para otro sistema de preservación. La tarea en segundo plano la crea en unos minutos.",
  "preservation.bags.not_permitted": "Solo los administradores del sistema pueden crear bolsas.",
  "preservation.bags.unreadable": "No se pudieron leer las bolsas: {problem}",
  "preservation.bags.unavailable":
    "No se pueden crear bolsas en este servidor: se escriben junto a las copias de seguridad, y la carpeta de copias de seguridad no se puede usar. La pestaña Backups explica por qué.",
  "preservation.bags.reauth": "Para crear una bolsa o cambiar la configuración de bolsas",
  "preservation.bags.make_title": "Crear una bolsa",
  "preservation.bags.what": "Qué contiene:",
  "preservation.bags.what.site": "Todo lo que el público ve en {site}",
  "preservation.bags.what.full":
    "Todos los registros y archivos (una bolsa completa, con datos del personal incluidos)",
  "preservation.bags.what.record":
    "{scope, select, collection {Una colección y lo archivado bajo ella} other {Un registro}} ({contents, select, full {completa} other {pública}}), {record}",
  "preservation.bags.make": "Crear la bolsa",
  "preservation.bags.record.lead":
    "Un solo archivo con este registro, sus archivos y su historial de preservación en el formato BagIt, para una copia fuera del sitio o para otro sistema de preservación. Una bolsa pública contiene solo lo publicado en este sitio.",
  "preservation.bags.record.unit_lead":
    "Un solo archivo con esta unidad, o esta unidad con todo lo archivado bajo ella y su instrumento de descripción (EAD), en el formato BagIt, para una copia fuera del sitio o para otro sistema de preservación. Una bolsa pública contiene solo lo publicado en este sitio.",
  "preservation.bags.record.choice":
    "{scope, select, collection {Esta unidad y todo lo archivado bajo ella} other {Este registro y sus archivos}}, {contents, select, full {con todos los campos y archivos (una bolsa completa, con datos del personal incluidos)} other {tal como lo ve el público}}",
  "preservation.bags.record.asked":
    "Solicitada. La tarea en segundo plano crea la bolsa en unos minutos; descárguela desde la configuración de Bolsas.",
  "preservation.bags.record.nothing_to_choose":
    "Este sitio todavía no tiene una dirección pública en este servidor y las bolsas completas están desactivadas, así que no hay nada con qué crear una bolsa.",
  "preservation.bags.record.see_all": "Bolsas solicitadas y la configuración de bolsas completas",
  "preservation.bags.nothing_to_choose":
    "Ningún sitio tiene todavía una dirección pública en este servidor y las bolsas completas están desactivadas, así que no hay nada con qué crear una bolsa.",
  "preservation.bags.one_at_a_time":
    "Se crea una bolsa a la vez: podrá pedir la siguiente cuando esta esté terminada.",
  "preservation.bags.asked":
    "Solicitada. La tarea en segundo plano crea la bolsa en unos minutos; esta lista muestra cuándo está lista.",
  "preservation.bags.in_progress": "Se está creando una bolsa. Pida la siguiente cuando termine.",
  "preservation.bags.conflict":
    "Otra persona cambió la configuración mientras tanto. La página muestra ahora la suya.",
  "preservation.bags.full_title": "Bolsas completas",
  "preservation.bags.full_is_off":
    "Las bolsas completas están desactivadas: las bolsas contienen solo lo que ve el público. Una bolsa completa contiene todos los campos y archivos, incluidos los datos solo para el personal y de donantes, así que actívelas solo si las bolsas se guardarán en un lugar tan seguro como las copias de seguridad.",
  "preservation.bags.full_is_on":
    "Las bolsas completas están activadas: un administrador del sistema puede crear una bolsa con todos los registros y archivos, incluidos los datos solo para el personal y de donantes. Para descargar una se necesita un método de inicio de sesión en dos pasos.",
  "preservation.bags.turn_on": "Activar las bolsas completas",
  "preservation.bags.turn_off": "Desactivar las bolsas completas",
  "preservation.bags.full_on": "Las bolsas completas están activadas.",
  "preservation.bags.full_off": "Las bolsas completas están desactivadas.",
  "preservation.bags.list_title": "Bolsas solicitadas",
  "preservation.bags.none": "Todavía no se ha solicitado ninguna bolsa.",
  "preservation.bags.state.waiting": "en espera de la tarea en segundo plano",
  "preservation.bags.state.building": "creándose",
  "preservation.bags.state.done": "lista",
  "preservation.bags.state.failed": "no se pudo crear",
  "preservation.bags.state.removed": "ya no se conserva",
  "preservation.bags.asked_at": "solicitada el {when, date, medium}.",
  "preservation.bags.done_row":
    "{records, plural, one {# registro} other {# registros}}, {files, plural, one {# archivo} other {# archivos}} en total, {size}.",
  "preservation.bags.failed_row": "Motivo: {code}.",
  "preservation.bags.download": "Descargar",
  "preservation.bags.download_part": "Parte {part} de {parts}",
  "preservation.bags.kept":
    "Las bolsas terminadas se conservan 14 días y luego se eliminan del servidor. Una bolsa grande se descarga en partes: únalas de nuevo en orden (en Mac o Linux, cat part-* > bag.tar) antes de descomprimirla.",
  "preservation.history.copy":
    "Copia de preservación: un TIFF de línea base, {width} × {height} píxeles, {size}, creado el {when, date, medium}. El original se conserva tal como estaba.",
  "preservation.history.copy_download": "Descargar la copia de preservación",
  "preservation.history.caption": "Eventos, los más recientes primero",
  "preservation.history.col.when": "Cuándo",
  "preservation.history.col.event": "Evento",
  "preservation.history.col.outcome": "Resultado",
  "preservation.history.col.by": "Por",
  "preservation.history.col.found": "Hallazgo",
  "preservation.history.type":
    "{type, select, ingestion {Almacenado} virus_check {Análisis antivirus} format_identification {Formato identificado} fixity_check {Comprobación de integridad} replication {Copiado a la segunda ubicación} migration {Copia de preservación creada} validation {Comprobado contra su formato} other {Otro}}",
  "preservation.history.outcome":
    "{outcome, select, success {Realizado} failure {Problema encontrado} other {No se pudo realizar}}",
  "preservation.history.agent.person": "Un antiguo miembro del personal",
  "preservation.history.agent.oculus": "Oculus",
  "preservation.history.found_format":
    "{name} (ID de PRONOM {puid}; {risk, select, preferred {preferido} acceptable {aceptable} at_risk {en riesgo} other {no identificado}}).",
  "preservation.history.fixity_failure":
    "{location, select, second {En la segunda ubicación: } other {}}{failure, select, mismatch {La copia almacenada había cambiado.} missing {Faltaba la copia almacenada.} other {No se pudo leer la copia almacenada.}}",
  "preservation.history.signature": "Virus encontrado: {signature}.",
  "preservation.history.scan_failure":
    "{failure, select, timeout {El escáner tardó demasiado.} unavailable {No se pudo contactar el escáner.} too_large {Demasiado grande para el escáner.} other {No se pudo terminar el análisis.}}",
  "preservation.history.related": "La suma de verificación de la copia comienza con {content}.",
  "preservation.history.more":
    "Solo se muestran los 500 eventos más recientes; la descarga PREMIS contiene los mismos.",
  "records.no_captions.title": "¿Publicar sin subtítulos?",
  "records.no_captions.lead":
    "Las personas sordas o con dificultades auditivas siguen una grabación mediante sus subtítulos. Puede agregarlos en el panel Play de la grabación, o publicar ahora y agregarlos más tarde.",
  "records.no_captions.confirm": "Publicar de todos modos",
  "records.no_captions.cancel": "No publicar todavía",
  "adjust.straighten_group": "Enderezar",
  "adjust.straighten": "Enderezar (grados en sentido horario, de -10 a 10; se aplica un recorte)",
  "audit.two_step_reset.lost_code_link":
    "Restableció su propio inicio de sesión en dos pasos con el enlace «¿Perdió su código?» que se le envió por correo",
  "audit.sign_in_picture.chosen":
    "Eligió {record} como imagen para las pantallas de inicio de sesión",
  "audit.sign_in_picture.credit_changed":
    "Cambió la línea de crédito de {record} en las pantallas de inicio de sesión",
  "audit.sign_in_picture.removed": "Quitó {record} de las pantallas de inicio de sesión",
  "settings.sign_in.lost_code": "Permitir restablecer un código perdido por correo electrónico",
  "settings.sign_in.lost_code_help":
    "Después de la contraseña correcta, la pantalla del código ofrece «¿Perdió su código?»: un enlace a la dirección de la propia cuenta que, si se abre en un plazo de 30 minutos, anula la aplicación de autenticación anterior o los códigos enviados por correo y los códigos de recuperación, e inicia una nueva configuración. Se avisa a la persona y a los administradores del sistema. Requiere que el correo de Oculus esté configurado.",
  "settings.sign_in.lost_code_warning":
    "Con esto activado, cualquiera que conozca la contraseña de un miembro del personal y pueda leer su correo puede entrar, incluidos los administradores del sistema, y quien tenga la contraseña de la base de datos puede restablecer el inicio de sesión en dos pasos de cualquiera (y volver a activar esto). Desactívelo para que las personas usen sus códigos de recuperación o pidan ayuda a un administrador del sistema.",
  "auth.signin.provider": "Iniciar sesión con {label}",
  "auth.signin.provider_busy": "Yendo a {label}…",
  "auth.signin.or": "O con su dirección de correo electrónico y contraseña",
  "auth.signin.provider_failed":
    "Ese inicio de sesión no funcionó. Solo las personas que ya tienen una cuenta de Oculus y una aplicación de autenticación pueden iniciar sesión así. Intente de nuevo o inicie sesión con su contraseña.",
  "auth.signin.confirm_title": "Confirme que es usted",
  "auth.signin.confirmed":
    "Funcionó. Cierre esta pestaña, vuelva a la página en la que estaba y escriba allí su código de Oculus.",
  "auth.signin.not_confirmed":
    "Eso no confirmó que sea usted. Cierre esta pestaña y, en cambio, escriba su contraseña de Oculus en la página en la que estaba. Si esto sigue pasando, puede que la cuenta de su organización no le indique a Oculus cuándo inició sesión allí por última vez.",
  "settings.providers.title": "Iniciar sesión con las cuentas de su organización",
  "settings.providers.lead":
    "Permita que las personas inicien sesión con sus cuentas de Google Workspace, Microsoft Entra ID u otras cuentas de OpenID Connect en lugar de su contraseña de Oculus. Después se sigue pidiendo el código propio de Oculus, así que solo quienes tengan una aplicación de autenticación pueden iniciar sesión así. Las cuentas se siguen creando e invitando aquí, y se relacionan por su dirección de correo electrónico; los roles no cambian.",
  "settings.providers.callback":
    "Cuando registre Oculus con el proveedor, indique esta dirección de retorno: {address}",
  "settings.providers.none": "Todavía no hay proveedores.",
  "settings.providers.on": "Activado",
  "settings.providers.off": "Desactivado",
  "settings.providers.domains": "Para {domains}",
  "settings.providers.add": "Agregar un proveedor",
  "settings.providers.edit": "Cambiar",
  "settings.providers.remove": "Quitar",
  "settings.providers.remove_confirm": "Quitar {label} definitivamente",
  "settings.providers.cancel": "Cancelar",
  "settings.providers.save": "Guardar proveedor",
  "settings.providers.label": "Nombre en el botón de inicio de sesión",
  "settings.providers.issuer": "Emisor",
  "settings.providers.issuer_help":
    "La dirección https del proveedor tal como la indica su página de configuración: https://accounts.google.com para Google, https://login.microsoftonline.com/<your tenant ID>/v2.0 para Microsoft.",
  "settings.providers.client_id": "ID de cliente",
  "settings.providers.secret": "Secreto de cliente",
  "settings.providers.secret_new": "Reemplazar el secreto de cliente",
  "settings.providers.secret_help":
    "Al menos 16 caracteres. Se guarda cifrado y no se vuelve a mostrar.",
  "settings.providers.secret_kept":
    "Hay un secreto guardado que termina en {hint}. Deje esto vacío para conservarlo.",
  "settings.providers.domains_label": "Dominios de correo",
  "settings.providers.domains_help":
    "Los dominios cuyas personas pueden iniciar sesión así, separados por espacios o comas, como example.org.",
  "settings.providers.enabled": "Activado: se ofrece en la pantalla de inicio de sesión",
  "settings.providers.trust":
    "Nuestra organización administra las direcciones que entrega este proveedor",
  "settings.providers.trust_warning":
    "Marque esto solo para un proveedor que no envía prueba de que se haya verificado una dirección (Microsoft Entra ID) y solo para su propio inquilino: cualquiera que pueda cambiar allí la dirección de una persona podría iniciar sesión como ella, si también tuviera su aplicación de autenticación.",
  "settings.providers.reauth": "Para cambiar cómo inician sesión las personas",
  "settings.providers.loading": "Cargando…",
  "auth.code.lost": "¿Perdió su código?",
  "auth.code.lost_sent":
    "Si esta cuenta puede volver a empezar por correo electrónico, hay un enlace en camino a su propia dirección. Ábralo en un plazo de 30 minutos. Al abrirlo, sus códigos anteriores y códigos de recuperación dejan de funcionar.",
  "auth.code.lost_no_mail":
    "¿Perdió su código? Use uno de sus códigos de recuperación o pida a un administrador del sistema que restablezca su inicio de sesión en dos pasos.",
  "auth.setup.lost": "¿Perdió el correo? Envíe un enlace para empezar de nuevo",
  "auth.setup.from_lost_link":
    "Su inicio de sesión en dos pasos anterior se restableció con el enlace de su correo. Configure uno nuevo ahora.",
  "auth.lost.title": "Volver a empezar su inicio de sesión en dos pasos",
  "auth.lost.working": "Comprobando el enlace de su correo…",
  "auth.lost.sign_in_first":
    "Inicie sesión con su contraseña en este navegador para usar el enlace de su correo.",
  "auth.lost.dead_title": "Este enlace no se puede usar",
  "auth.lost.dead_intro": "No se cambió el inicio de sesión en dos pasos.",
  "auth.lost.not_valid":
    "Puede haber vencido, haberse usado ya o haber sido reemplazado por uno más reciente. Inicie sesión y pida uno nuevo.",
  "auth.lost.no_link": "Esta página necesita el enlace del correo.",
  "visitor_providers.title": "Cuentas de Google y Microsoft",
  "visitor_providers.help":
    "Los visitantes también pueden iniciar sesión con una cuenta de Google o Microsoft, además del código enviado por correo. Solo entran con una dirección de correo que Google o Microsoft haya verificado como suya, y nunca obtienen acceso de personal.",
  "visitor_providers.on": "{provider}: los visitantes pueden iniciar sesión con él.",
  "visitor_providers.off": "{provider}: desactivado.",
  "visitor_providers.not_ready":
    "{provider}: sin configurar. Primero un administrador del sistema debe ingresar los datos de su organización.",
  "visitor_providers.turn_on": "Activar {provider}",
  "visitor_providers.turn_off": "Desactivar {provider}",
  "visitor_providers.site_off":
    "Solo cuenta mientras los visitantes puedan iniciar sesión en este sitio.",
  "visitor_providers.enter": "Ingresar los datos de {provider}",
  "visitor_providers.change": "Cambiar los datos de {provider}",
  "visitor_providers.form": "La aplicación de su organización en {provider}",
  "visitor_providers.shared": "Los mismos datos sirven para todos los sitios de su organización.",
  "visitor_providers.callback":
    "Dirección para registrar con {provider} para este sitio: {address}",
  "visitor_providers.no_callback":
    "Este sitio todavía no tiene una dirección pública, así que no se puede registrar.",
  "visitor_providers.microsoft_claims":
    "En el manifiesto de la aplicación en Microsoft, agregue email y xms_edov a las notificaciones opcionales del token de ID. Sin ellas se rechaza todo inicio de sesión con Microsoft.",
  "visitor_providers.client_id": "ID de cliente",
  "visitor_providers.secret": "Secreto de cliente",
  "visitor_providers.secret_help": "Se guarda sellado y no se vuelve a mostrar.",
  "visitor_providers.secret_kept":
    "Déjelo vacío para conservar el que termina en {hint}. Un ID de cliente nuevo necesita el suyo.",
  "visitor_providers.save": "Guardar los datos",
  "visitor_providers.cancel": "Cancelar",
  "visitor_providers.remove": "Quitar los datos de {provider}",
  "visitor_providers.remove_confirm":
    "Quitar {provider} de todos los sitios y cerrar la sesión de todos los que entraron con él",
  "visitor_providers.reauth": "Para cambiar cómo inician sesión los visitantes",
  "templates.public_opt_in.label": "Permitir este campo en páginas públicas",
  "templates.public_opt_in.locked":
    "El dinero, las direcciones de correo y los números de teléfono son solo para el personal, a menos que permita abajo este campo en páginas públicas.",
  "templates.public_opt_in.on":
    "Elija Público arriba para mostrarlo una vez publicado: para los datos de contacto de su organización o un precio de venta, nunca los de un particular.",
  "templates.public_opt_in.off":
    "Solo para el personal. Permítalo solo para los datos de contacto de su organización o un precio que quiera publicar.",
  "search.exhibition_history":
    "Mostrar en la página pública de un objeto las exposiciones en las que estuvo",
  "search.exhibition_history_help":
    "El título de cada exposición y sus fechas de apertura y cierre, una vez instalada. Nunca sus curadores, notas, vitrinas ni posiciones.",
  "embed.title": "Mostrar en otros sitios web",
  "embed.lead":
    "Permita que otro sitio web, como el sitio WordPress de su organización, muestre en un marco la búsqueda, los registros más recientes, una colección o un objeto de este sitio. Solo aparece lo que este sitio ya muestra al público, y cada registro se abre aquí en una pestaña nueva.",
  "embed.origins": "Sitios web que pueden mostrar este sitio",
  "embed.origins_help":
    "Una dirección por línea, como https://www.example.org (solo https, sin página después del nombre). Máximo {max}. Guarde para aplicar.",
  "embed.off":
    "No hay ningún sitio web en la lista, así que ningún otro sitio web puede mostrar este sitio.",
  "embed.kind": "Qué mostrar",
  "embed.kind.search": "Buscar en la colección",
  "embed.kind.browse": "Registros más recientes",
  "embed.kind.set": "Una colección",
  "embed.kind.item": "Un objeto",
  "embed.set": "Nombre de la colección",
  "embed.set_help": "Tal como sus registros la muestran en Collection en el sitio público.",
  "embed.item": "ID del objeto",
  "embed.item_help": "El ID al final de la dirección pública del objeto (…/records/ID).",
  "embed.code": "Código para insertar",
  "embed.code_help":
    "Péguelo en un bloque de HTML personalizado o un widget de HTML en un sitio web de la lista anterior. Funciona solo allí, después de guardar.",
  "embed.code_waiting": "Complete el cuadro de arriba para obtener el código para insertar.",
  "embed.no_address":
    "Este sitio todavía no tiene una dirección pública, así que no hay código para insertar. Un administrador del sistema le asigna una en Configuración del sistema › Sites.",
  "embed.frame_title": "Colección de {site}",
  "research_request.open": "Crear solicitudes para la sala de lectura",
  "research_request.title":
    "Solicitudes de sala de lectura a partir de esta solicitud de investigación",
  "research_request.lead":
    "Elija quién pide y luego las cajas, carpetas u objetos que quiere. Cada uno se convierte en una solicitud en espera en Checkouts, y este envío se archiva.",
  "research_request.add_researcher": "Agregar a {name} como nuevo investigador",
  "research_request.researcher": "Investigador: {name}",
  "research_request.record": "Caja, carpeta u objeto solicitado",
  "research_request.none_yet": "Todavía no se ha elegido nada.",
  "research_request.remove": "Quitar {title}",
  "research_request.send":
    "{count, plural, =0 {Crear las solicitudes} one {Crear # solicitud} other {Crear # solicitudes}}",
  "research_request.note": "De la solicitud de investigación del sitio público del {day}",
  "research_request.done":
    "Las solicitudes están en espera en Checkouts, y el envío está archivado.",
  "pages.block.institution": "Institución depositaria",
  "pages.block.recordmap": "Mapa de registros",
  "pages.recordmap.heading_help": "Si se deja vacío: «The collection on a map».",
  "pages.recordmap.help":
    "Todos los registros públicos de este sitio que tienen una posición en un mapa, agrupados donde están cerca, con filtros por tipo y década y una lista junto al mapa. Las posiciones difuminadas siguen difuminadas y las ocultas se omiten.",
  "pages.recordmap.linked_places": "Usar las posiciones de los lugares vinculados",
  "pages.recordmap.linked_places_help":
    "Un registro sin posición propia se muestra en el primer lugar público que nombra, cuando su página pública nombra ese lugar. El proveedor del mapa verá entonces dónde están esos lugares.",
  "pages.institution.record": "ID del registro de la institución depositaria",
  "pages.institution.record_help":
    "Un registro publicado hecho con los campos de Holding institution (ISDIAH): aquí se muestran su dirección, contacto, horarios, acceso, accesibilidad y fondos.",
  "pages.institution.heading_help": "El título del registro si está vacío.",
  "pages.block.random": "Objetos al azar",
  "pages.random.heading": "Encabezado (opcional; «From the collection» si está vacío)",
  "pages.random.count": "Cuántos registros",
  "pages.random.count_help":
    "De 1 a {max}: distintos, elegidos al azar, cada vez que alguien abre la página.",
  "pages.random.kind": "Tipo de registro",
  "pages.random.kind_any": "Cualquiera",
  "pages.random.kind_object": "Objetos",
  "pages.random.kind_archival_unit": "Unidades archivísticas",
  "pages.random.kind_agent": "Personas y organizaciones",
  "pages.random.kind_place": "Lugares",
  "pages.random.kind_event": "Eventos",
  "pages.random.lead":
    "Algunos de los registros públicos del sitio al azar, como tarjetas con sus imágenes, al estilo de «From the collection» en la página de inicio. Solo se muestran registros públicos en este sitio.",
  "packs.title": "Paquetes de secciones y widgets",
  "packs.lead":
    "Secciones y widgets listos para el constructor de páginas, hechos solo con los widgets del propio constructor y los colores y tamaños del tema. Cada paquete se comprueba antes de instalarse; nada en ellos puede ejecutar código ni enlazar a ningún sitio.",
  "packs.none": "No hay paquetes instalados.",
  "packs.unreadable":
    "Esta versión de Oculus no puede leer este paquete. Instale una versión más reciente de él.",
  "packs.version": "Versión {version}, {count, plural, one {# preajuste} other {# preajustes}}",
  "packs.install_file": "Instalar un paquete desde un archivo",
  "packs.open_directory": "Abrir el directorio",
  "packs.directory_title": "Directorio de temas y paquetes",
  "packs.directory_loading": "Abriendo el directorio…",
  "packs.directory_empty": "El directorio todavía no lista nada.",
  "packs.kind_pack": "Paquete, versión {version}",
  "packs.kind_theme": "Tema, versión {version}",
  "packs.up_to_date": "Instalado, esta versión.",
  "packs.install": "Instalar {name}",
  "packs.update": "Actualizar {name} (instalada: {version})",
  "packs.installed": "{name} está instalado.",
  "packs.reauth_reason": "Para instalar o quitar un paquete o un tema",
  "site_packs.title": "Secciones listas para las páginas de este sitio",
  "site_packs.lead":
    "Marque los paquetes que se ofrecerán en el constructor de páginas de este sitio: están en su Library, en Packs. Al usar una sección se copia en la página, así que cambiar esto después nunca cambia una página.",
  "site_packs.unread": "No se pudieron listar las secciones listas en este momento.",
  "site_packs.save": "Guardar lo que ofrece el constructor",
  "site_packs.saved": "Guardado. El constructor de páginas ofrece estos paquetes.",
  "packs.remove": "Quitar {name}",
  "packs.remove_title": "¿Quitar el paquete {name}?",
  "packs.remove_help":
    "Las páginas que ya usan sus secciones las conservan. Nadie podrá agregarlas a una página desde el paquete, a menos que se vuelva a instalar.",
  "packs.remove_confirm": "Quitar el paquete",
  "packs.removed": "{name} se quitó.",
  "audit.pack_removed": "Quitó el paquete «{name}»",
  "advanced_design.title": "Diseño avanzado",
  "advanced_design.help":
    "Permite que las páginas de este sitio usen colores, tamaños y espaciados fuera de su tema en el constructor de páginas. Si está desactivado, todas las opciones provienen del tema y las páginas que no pasan las comprobaciones de accesibilidad no se pueden publicar.",
  "advanced_design.on_locked":
    "Activado para este sitio. Solo un administrador del sistema puede desactivarlo.",
  "advanced_design.off_locked":
    "Desactivado para este sitio. Solo un administrador del sistema puede activarlo.",
  "advanced_design.turn_on": "Activar Diseño avanzado para este sitio",
  "advanced_design.warning":
    "Las opciones fuera del tema pueden hacer que las páginas sean difíciles o imposibles de usar para las personas con discapacidad, y que el sitio deje de cumplir con la ADA. El constructor advierte sobre cada una, pero no lo impide. Actívelo solo si alguien va a revisar cada advertencia.",
  "advanced_design.understood": "Entiendo, y alguien revisará cada advertencia",
  "advanced_design.turning_off":
    "Las páginas conservan sus valores personalizados, pero una página que tenga alguno no se puede publicar hasta que cada uno se reemplace por un valor del tema. El constructor los enumera.",
  "advanced_design.saved": "Guardado.",
  "advanced_design.save": "Guardar Diseño avanzado",
  "menus.heading_only": "Solo un encabezado para su menú desplegable (sin enlace propio)",
  "menus.heading_label": "Encabezado",
  "menus.indent": "Al desplegable de arriba",
  "menus.indent_label": "Poner {name} en el desplegable del elemento de arriba",
  "menus.outdent": "Fuera del desplegable",
  "menus.outdent_label": "Sacar {name} del desplegable",
  "menus.remove": "Quitar",
  "menus.remove_label": "Quitar {name}",
  "menus.move_up": "Subir",
  "menus.move_down": "Bajar",
  "menus.item_n": "Enlace {n}",
  "menus.drop_down_of": "El desplegable de {name}",
  "menus.sub_item": "{name} › {child}",
  "menus.add_sub": "Agregar un enlace al desplegable de {name}",
  "menus.order": "Orden del menú principal",
  "menus.order_help":
    "Arrastre un elemento por su asa antes, después o encima de otro (para meterlo en su desplegable), o presione Enter en el asa y use las teclas de flecha. Un desplegable contiene solo enlaces, de un solo nivel.",
  "menus.drag": "Mover {name}",
  "insurance.remind.title": "Recordar al personal la renovación",
  "insurance.remind.lead":
    "Envía a cada miembro del personal que pueda leer estas pólizas un solo correo que las enumera: solo aseguradora, número y día de vencimiento, nunca la cobertura ni lo asegurado. Una póliza se vuelve a recordar solo después de 7 días.",
  "insurance.remind.note": "Una nota para el recordatorio (opcional)",
  "insurance.remind.note_help":
    "Texto sin formato: quién la está renovando, por ejemplo. Nunca un número de cuenta.",
  "insurance.remind.send":
    "{count, plural, one {Recordar al personal # póliza} other {Recordar al personal # pólizas}}",
  "insurance.remind.sent":
    "{sent, plural, =0 {No se envió correo a nadie} one {Se envió correo a # persona} other {Se envió correo a # personas}} sobre {reminded, plural, =0 {ninguna póliza} one {# póliza} other {# pólizas}}; {skipped, plural, =0 {no se omitió ninguna} one {se omitió #} other {se omitieron #}}.",
  "insurance.remind.no_mail": "No enviado: Oculus no tiene el correo configurado.",
  "insurance.remind.reminded": "Se recordó al personal el {when}",
  "frame.nav.item_messages": "Mensajes sobre objetos",
  "frame.nav.statistics": "Estadísticas",
  "itemmessages.title": "Mensajes sobre objetos",
  "itemmessages.title_site": "Mensajes sobre objetos: {site}",
  "itemmessages.lead":
    "Lo que los visitantes enviaron desde «Do you know more about this item? · Report a problem» en las páginas públicas de este sitio. Sus nombres y datos de contacto son personales: solo se muestran aquí, a los administradores del sitio y a las personas que ellos elijan. Nada de lo que envía un visitante cambia un registro por sí solo.",
  "itemmessages.one_item": "Se muestran los mensajes sobre un objeto.",
  "itemmessages.every_item": "Mostrar los mensajes de todos los objetos",
  "itemmessages.managers_only":
    "Solo los administradores de este sitio, los administradores del sistema y las personas que los administradores elijan pueden leer sus mensajes sobre objetos.",
  "itemmessages.which": "Qué mensajes",
  "itemmessages.state.new": "Nuevo",
  "itemmessages.state.read": "Leído",
  "itemmessages.state.answered": "Respondido",
  "itemmessages.state.closed": "Cerrado",
  "itemmessages.state.all": "Todos",
  "itemmessages.mark.new": "Marcar como nuevo",
  "itemmessages.mark.read": "Marcar como leído",
  "itemmessages.mark.answered": "Marcar como respondido",
  "itemmessages.mark.closed": "Cerrar",
  "itemmessages.kind.know_more": "Sabe más al respecto",
  "itemmessages.kind.wrong": "Algo está mal",
  "itemmessages.kind.broken": "Imagen o enlace roto",
  "itemmessages.kind.harmful": "Contenido dañino u ofensivo",
  "itemmessages.kind.privacy": "Solicitud de privacidad o de retiro",
  "itemmessages.urgent": "Urgente",
  "itemmessages.about": "Acerca de",
  "itemmessages.untitled": "Objeto sin título",
  "itemmessages.on_public_site": "En el sitio público",
  "itemmessages.received": "Recibido {when}",
  "itemmessages.sender": "De",
  "itemmessages.email": "Correo electrónico",
  "itemmessages.phone": "Teléfono",
  "itemmessages.message": "Mensaje",
  "itemmessages.how_known": "Cómo lo sabe",
  "itemmessages.file": "Enviado con el mensaje",
  "smart.hidden_kept": "{field} está oculto, y su valor se conserva solo para el personal:",
  "smart.hidden.filled": "se pregunta solo cuando {field} tiene un valor.",
  "smart.hidden.empty": "se pregunta solo cuando {field} está vacío.",
  "smart.hidden.equals": "se pregunta solo cuando {field} es {value}.",
  "smart.hidden.not_equals": "se pregunta solo cuando {field} no es {value}.",
  "smart.hidden.one_of": "se pregunta solo cuando {field} es uno de: {values}.",
  "smart.fills_itself": "Se completa solo a partir de otros campos al guardar el registro.",
  "smart.yes": "sí",
  "smart.show": "Mostrar este campo",
  "smart.show.always": "Siempre",
  "smart.show.when": "Solo según {field}",
  "smart.show.help":
    "Un campo que se muestra solo a veces es obligatorio solo cuando se muestra. Un valor que ya tenga se conserva para el personal cuando está oculto.",
  "smart.test": "Mostrarlo cuando ese campo",
  "smart.test.filled": "tiene un valor",
  "smart.test.empty": "está vacío",
  "smart.test.equals": "es",
  "smart.test.not_equals": "no es",
  "smart.test.one_of": "es uno de",
  "smart.value": "Valor",
  "smart.values": "Valores, uno por línea",
  "smart.values.help":
    "El campo se muestra cuando el otro campo contiene exactamente uno de estos.",
  "smart.values.list_help": "Use los valores almacenados de la lista: {values}.",
  "smart.calc": "Se completa solo",
  "smart.calc.none": "No, se escribe",
  "smart.calc.help":
    "Un campo que se completa solo se calcula a partir de otros campos cada vez que se guarda el registro; nunca se escribe.",
  "smart.calc.sum": "El total de campos numéricos",
  "smart.calc.years_between": "Años completos entre dos fechas (una edad)",
  "smart.calc.days_between": "Días entre dos fechas",
  "smart.calc.join": "Otros campos unidos (un título para mostrar)",
  "smart.calc.from": "Desde la fecha en",
  "smart.calc.to": "Hasta la fecha en",
  "smart.calc.fields": "Campos que lee",
  "smart.calc.separator": "Poner entre las partes",
  "smart.calc.separator_help": "Hasta 10 caracteres. Si se deja vacío, un espacio.",
  "smart.no": "no",
  "itemmessages.file_download": "Descargar {name} ({size})",
  "itemmessages.file_size_kb": "{n} KB",
  "itemmessages.file_size_mb": "{n} MB",
  "itemmessages.file_scan_pending":
    "{name}: se está analizando en busca de virus. Intente de nuevo en unos minutos.",
  "itemmessages.file_quarantined":
    "{name}: se encontró un virus en él, así que está en cuarentena.",
  "itemmessages.file_scan_failed": "{name}: todavía no se pudo analizar en busca de virus.",
  "itemmessages.note": "Nota para el personal",
  "itemmessages.save_note": "Guardar la nota",
  "itemmessages.delete": "Eliminar",
  "itemmessages.delete_ask":
    "¿Eliminar este mensaje y los datos del remitente? Esto no se puede deshacer.",
  "itemmessages.delete_yes": "Sí, eliminarlo",
  "itemmessages.none_new":
    "Nada nuevo. Los mensajes llegan aquí cuando los visitantes envían uno desde la página de un objeto.",
  "itemmessages.none": "No hay ninguno aquí.",
  "itemmessages.what": "mensajes",
  "itemmessages.marked": "Mensaje de {name}: {state}.",
  "itemmessages.note_saved": "Mensaje de {name}: nota guardada.",
  "itemmessages.deleted": "Mensaje de {name} eliminado.",
  "statistics.title": "Estadísticas",
  "statistics.lead":
    "Cómo se usa el sitio público: páginas de objetos vistas (incluidas las colecciones), otras páginas vistas (la página de inicio, la exploración y sus propias páginas), archivos descargados, lo que la gente buscó sin encontrar nada y los sitios que la enviaron. Se cuenta sin rastrear a nadie: sin cookies, sin guardar direcciones y excluyendo los motores de búsqueda y bots conocidos.",
  "statistics.not_yours": "No existe ese sitio o usted no lo administra.",
  "statistics.span": "Qué días",
  "statistics.from": "Primer día (AAAA-MM-DD)",
  "statistics.to": "Último día (AAAA-MM-DD)",
  "statistics.by": "Contar por",
  "statistics.by_day": "Día",
  "statistics.by_month": "Mes",
  "statistics.by_year": "Año",
  "statistics.show": "Mostrar",
  "statistics.csv": "Descargar como CSV",
  "statistics.totals":
    "En total: {views} vistas de páginas de objetos, {downloads} descargas, {searches} búsquedas, {empty} sin resultados.",
  "statistics.none": "No se contó nada en estos días.",
  "statistics.by_period": "Por período",
  "statistics.col.period": "Período",
  "statistics.col.views": "Vistas de páginas de objetos",
  "statistics.col.downloads": "Descargas",
  "statistics.col.searches": "Búsquedas",
  "statistics.col.empty": "Sin resultados",
  "statistics.col.scans": "Escaneos de etiquetas",
  "statistics.col.pages": "Vistas de otras páginas",
  "statistics.pages_total": "Otras páginas vistas: {pages}. Todas las páginas juntas: {all}.",
  "statistics.top_pages": "Páginas más vistas",
  "statistics.home_page": "Página de inicio",
  "statistics.browse_page": "Explorar",
  "statistics.page": "{title} ({address})",
  "statistics.scans_total": "Códigos QR de etiquetas escaneados: {scans}.",
  "statistics.top_scans": "Etiquetas más escaneadas",
  "statistics.top_items": "Objetos más vistos",
  "statistics.top_downloads": "Objetos más descargados",
  "statistics.top_searches": "Lo más buscado",
  "statistics.empty_searches": "Búsquedas sin resultados",
  "statistics.referrers": "Sitios que enviaron visitantes",
  "statistics.deleted_item": "Un objeto eliminado desde entonces",
  "itemmessages.count":
    "{all, plural, one {# mensaje del público} other {# mensajes del público}} ({unread} sin leer).",
  "itemmessages.read_them": "Leerlos",
  "itemmessages.kind_filter": "Tipo de mensaje",
  "itemmessages.every_kind": "Todos los tipos",
  "itemmessages.hide": "Retirar el objeto de los sitios públicos",
  "itemmessages.hide_ask":
    "¿Retirar este objeto ahora, mientras examina el reporte? Puede volver a publicarlo desde su página.",
  "itemmessages.hide_yes": "Sí, retirarlo",
  "itemmessages.hide_reason":
    "Retirado mientras el personal examina un reporte del público: {kind}.",
  "itemmessages.hidden":
    "El objeto ya no está en los sitios públicos. Su registro de cambios indica por qué.",
  "itemmessages.not_published": "El objeto no está publicado, así que nada cambió.",
  "itemmessages.tag_photos": "Etiquetar personas en sus fotos, con este mensaje al lado",
  "itemmessages.contact.make": "Crear un registro de persona para el remitente",
  "itemmessages.contact.prefilled":
    "De un mensaje del público: el nombre del remitente, {name}, ya está completado al empezar. Cuando se guarde el registro, copie su correo o teléfono de la tarjeta del mensaje a sus datos de contacto.",
  "itemmessages.beside.title": "Mensaje de {name}",
  "itemmessages.beside.tags_name_it":
    "Las etiquetas que agregue o cambie mientras esté abierto mencionan este mensaje en el registro de cambios de la etiqueta (nunca público, nunca el remitente).",
  "itemmessages.beside.back": "Volver a los mensajes de este objeto",
  "itemmessages.beside.gone": "Ese mensaje ya no está aquí o no se refiere a este objeto.",
  "itemmessages.alerts.title": "Enviar un correo cuando lleguen mensajes",
  "itemmessages.alerts.label":
    "Enviar un correo a los administradores de este sitio cuando los visitantes envíen mensajes",
  "itemmessages.alerts.help":
    "Los reportes urgentes se envían de inmediato; los demás, como máximo una vez por hora, para que una ráfaga genere un solo correo. El correo indica los tipos de mensaje y los objetos, nunca lo escrito ni quién lo envió. Se necesita que el correo de este servidor esté configurado.",
  "itemmessages.readers.title": "Quién más los lee",
  "itemmessages.readers.lead":
    "Además de los administradores de este sitio, las personas elegidas aquí pueden leer estos mensajes, marcarlos y escribir notas, mientras tengan un rol en este sitio. Solo los administradores eliminan mensajes y eligen lectores.",
  "itemmessages.readers.none": "No se ha elegido a nadie más.",
  "itemmessages.readers.choose": "Persona con un rol en este sitio",
  "itemmessages.readers.choose_placeholder": "Elija a alguien",
  "itemmessages.readers.add": "Permitirle leerlos",
  "itemmessages.readers.remove": "Impedir que {name} los lea",
  "itemmessages.readers.added": "{name} ya puede leer los mensajes sobre objetos de este sitio.",
  "itemmessages.readers.removed": "{name} ya no lee los mensajes sobre objetos de este sitio.",
  "settings.tab.sync_conflicts": "Conflictos de sincronización",
  "settings.categories": "Tipos de configuración",
  "settings.category.records": "Sitios y registros",
  "settings.category.people": "Personas y acceso",
  "settings.category.public": "Sitios públicos",
  "settings.category.files": "Archivos y preservación",
  "settings.category.system": "Sistema",
  "printed_fonts.tab": "Fuentes para formularios impresos",
  "printed_fonts.title": "Fuentes para formularios impresos",
  "printed_fonts.lead":
    'Los formularios impresos en chino, japonés o coreano necesitan fuentes demasiado grandes para incluirlas con Oculus. Descargue aquí la fuente de un idioma cuando la necesite: Oculus la obtiene del proyecto de las fuentes y la conserva solo si es exactamente el archivo esperado. Mientras tanto, un formulario en ese idioma imprime sus caracteres como "?" y lo indica.',
  "printed_fonts.caption": "Fuentes por idioma",
  "printed_fonts.column.language": "Idioma",
  "printed_fonts.column.state": "Instalada",
  "printed_fonts.column.action": "Descarga",
  "printed_fonts.language.sc": "Chino (simplificado)",
  "printed_fonts.language.tc": "Chino (tradicional)",
  "printed_fonts.language.jp": "Japonés",
  "printed_fonts.language.kr": "Coreano",
  "printed_fonts.installed": "Instalada",
  "printed_fonts.not_installed": "No instalada",
  "printed_fonts.download": "Descargar {language} ({size} MB)",
  "printed_fonts.downloading": "Descargando…",
  "printed_fonts.done":
    "La fuente de {language} está instalada. Los formularios impresos la usan de ahora en adelante.",
  "printed_fonts.mismatch":
    "El archivo descargado no era exactamente la fuente esperada, así que no se conservó. Intente de nuevo más tarde.",
  "printed_fonts.unreachable":
    "No se pudo conectar con el proyecto de las fuentes desde este servidor. Intente de nuevo más tarde o pregunte a su proveedor de alojamiento si el servidor puede hacer conexiones externas.",
  "printed_fonts.no_folder":
    "Este servidor no tiene carpeta de archivos (OCULUS_FILES_DIR), así que no hay dónde guardar las fuentes.",
  "printed_fonts.reauth": "Para descargar una fuente se necesita su contraseña otra vez.",
  "printed_fonts.source": "Fuentes: Noto Sans CJK, SIL Open Font License 1.1, de {source}",
  "settings.tab.sync_links": "Enlaces de sincronización",
  "sync.links.title": "Enlaces de sincronización",
  "sync.links.lead":
    "Una sincronización mantiene un conjunto de registros igual aquí y en otra instalación de Oculus. Cada instalación crea una clave para su propio conjunto y se la da a la otra; un enlace aquí usa la clave de la otra instalación y se ejecuta en segundo plano.",
  "sync.links.load_failed": "Esto no se pudo cargar. {problem}",
  "sync.links.reauth": "Para cambiar claves y enlaces de sincronización",
  "sync.links.no_secret_key":
    "Este servidor no tiene clave secreta (OCULUS_SECRET_KEY), así que no puede guardar de forma segura la clave de la otra instalación. Configure una primero.",
  "sync.links.changed_meanwhile":
    "El enlace cambió mientras tanto (una ejecución u otra persona). Ahora se muestra como está: intente de nuevo.",
  "sync.links.links": "Enlaces a otras instalaciones",
  "sync.links.no_hosts":
    "Todavía no puede ejecutarse ninguna sincronización: la configuración de este servidor no incluye ninguna otra instalación. Quien administra el servidor agrega el host de la otra instalación a OCULUS_SYNC_HOSTS.",
  "sync.links.hosts": "Este servidor puede sincronizar con: {hosts}.",
  "sync.links.host_unlisted":
    "Este enlace no puede ejecutarse: su host no está en la configuración OCULUS_SYNC_HOSTS del servidor.",
  "sync.links.new_host_unlisted":
    "Este host no está en la configuración OCULUS_SYNC_HOSTS del servidor. Puede crear el enlace ahora, pero no se ejecutará hasta que se agregue.",
  "sync.links.none": "Todavía no hay enlaces.",
  "sync.links.caption": "Enlaces a otras instalaciones, por nombre",
  "sync.links.column.install": "Otra instalación",
  "sync.links.column.what": "Qué copia",
  "sync.links.column.last_run": "Última ejecución (UTC)",
  "sync.links.column.state": "Estado",
  "sync.links.column.actions": "Acciones",
  "sync.links.its_key": "Su clave termina en …{hint}",
  "sync.links.through_key": "El conjunto {set}, mediante la clave {key}",
  "sync.links.direction": "En qué dirección",
  "sync.links.direction.both": "En ambas direcciones",
  "sync.links.direction.pull": "Solo de la otra instalación hacia aquí",
  "sync.links.direction.push": "Solo de aquí hacia la otra instalación",
  "sync.links.interval": "Con qué frecuencia",
  "sync.links.every_minutes": "Cada {count} minutos",
  "sync.links.every_hours": "{count, plural, one {Cada hora} other {Cada # horas}}",
  "sync.links.every_days": "{count, plural, one {Cada día} other {Cada # días}}",
  "sync.links.never_run": "Todavía no se ha ejecutado.",
  "sync.links.run_done":
    "{time}: terminó. Traídos aquí: {pulled}. Enviados: {pushed}. Cambiados en ambos: {conflicts}. Fallidos: {failed}.",
  "sync.links.run_more":
    "{time}: procesó un lote y continúa en la próxima ejecución. Traídos aquí: {pulled}. Enviados: {pushed}. Cambiados en ambos: {conflicts}. Fallidos: {failed}.",
  "sync.links.run_reviewing": "En espera de revisión: {count}.",
  "sync.links.run_stopped": "{time}: se detuvo. {reason}",
  "sync.links.stopped.format_differs":
    "Las dos instalaciones usan versiones de Oculus que no pueden sincronizarse entre sí. Actualice la más antigua.",
  "sync.links.stopped.host_not_allowed":
    "El host de la otra instalación no está en la configuración OCULUS_SYNC_HOSTS del servidor.",
  "sync.links.stopped.key_unreadable":
    "La clave de la otra instalación no se puede abrir con la clave secreta de este servidor. Quite el enlace y créelo de nuevo.",
  "sync.links.stopped.local_key_not_permitted":
    "La persona que creó el enlace ya no puede sincronizar su conjunto, o el conjunto ya no existe.",
  "sync.links.stopped.local_key_revoked":
    "La clave que usa aquí está revocada. Quite el enlace y créelo de nuevo con otra clave.",
  "sync.links.stopped.no_secret_key": "Este servidor no tiene clave secreta (OCULUS_SECRET_KEY).",
  "sync.links.stopped.not_public": "La dirección de la otra instalación no es pública.",
  "sync.links.stopped.remote_key_refused":
    "La otra instalación rechazó su clave. Puede que esté revocada allí: pida una nueva.",
  "sync.links.stopped.timeout": "La otra instalación tardó demasiado en responder.",
  "sync.links.stopped.too_many_records":
    "El conjunto tiene más registros de los que una sincronización puede manejar.",
  "sync.links.stopped.unreachable": "No se pudo conectar con la otra instalación.",
  "sync.links.stopped.other": "Motivo indicado: {code}.",
  "sync.links.see_conflicts":
    "{count, plural, one {# registro necesita que usted elija} other {# registros necesitan que usted elija}}",
  "sync.links.on": "Activado. Próxima ejecución después de las {time} UTC.",
  "sync.links.off": "Desactivado",
  "sync.links.turn_on": "Activar {name}",
  "sync.links.turn_off": "Desactivar {name}",
  "sync.links.turned_on": "{name} está activado.",
  "sync.links.turned_off": "{name} está desactivado. No se copia nada hasta que se active.",
  "sync.links.run_now": "Ejecutar {name} ahora",
  "sync.links.run_asked":
    "{name} se ejecutará la próxima vez que lo haga la tarea en segundo plano del servidor, normalmente en pocos minutos.",
  "sync.links.change": "Cambiar {name}",
  "sync.links.save_change": "Guardar el cambio",
  "sync.links.changed": "Se cambió {name}.",
  "sync.links.remove": "Quitar {name}",
  "sync.links.removed": "Se quitó {name}.",
  "sync.links.new_link": "Crear un enlace",
  "sync.links.key_first":
    "Primero cree abajo su propia clave de sincronización: un enlace copia los registros del conjunto de esa clave.",
  "sync.links.name": "Nombre de la otra instalación",
  "sync.links.url": "Su dirección",
  "sync.links.url_help": "Dónde está Oculus allí, comenzando con https://",
  "sync.links.remote_key": "La clave que le dio",
  "sync.links.remote_key_help":
    "Se crea en la otra instalación, en esta misma pantalla. Comienza con os_ y se guarda cifrada aquí: nadie puede volver a leerla.",
  "sync.links.local_key": "Su clave y conjunto aquí",
  "sync.links.local_key_help": "Solo se copian los registros de este conjunto.",
  "sync.links.key_option": "{key} ({set})",
  "sync.links.set_gone": "un conjunto que no aparece en su lista",
  "sync.links.choose": "Elija uno",
  "sync.links.as_you":
    "El enlace copia los registros del conjunto hacia y desde la otra instalación en nombre de usted, mientras sea administrador del sistema aquí.",
  "sync.links.make_link": "Crear el enlace",
  "sync.links.made": "El enlace a {name} está creado y activado.",
  "sync.links.keys": "Claves para otras instalaciones",
  "sync.links.keys_lead":
    "Una clave permite que otra instalación lea y cambie los registros de uno de sus conjuntos guardados, en nombre de usted. Désela solo a la persona que administra esa instalación.",
  "sync.links.no_keys": "Todavía no hay claves.",
  "sync.links.keys_caption": "Claves de sincronización, las más recientes primero",
  "sync.links.column.key_for": "Para",
  "sync.links.column.set": "Conjunto de registros",
  "sync.links.column.ends_in": "Termina en",
  "sync.links.column.made": "Creada",
  "sync.links.revoke": "Revocar la clave de {name}",
  "sync.links.revoked_on": "Revocada el {date}",
  "sync.links.key_revoked": "La clave de {name} está revocada.",
  "sync.links.new_key": "Crear una clave",
  "sync.links.set_first":
    "Primero guarde un conjunto de registros en la página Conjuntos: una clave corresponde a uno de sus propios conjuntos.",
  "sync.links.key_name": "Para qué instalación es",
  "sync.links.key_set": "Su conjunto de registros",
  "sync.links.key_set_help": "La otra instalación puede leer y cambiar solo estos registros.",
  "sync.links.make_key": "Crear la clave",
  "sync.links.secret":
    "La nueva clave, que se muestra solo esta vez. Cópiela ahora y envíela de forma segura:",
  "sync.links.secret_done": "Ya la copié",
  "sync.links.confirm.revoke_title": "¿Revocar esta clave?",
  "sync.links.confirm.revoke":
    "La instalación que usa la clave de {name} ya no podrá leer ni cambiar el conjunto aquí. Esto no se puede deshacer; puede crear otra clave.",
  "sync.links.confirm.revoke_used":
    "Estos enlaces de aquí también la usan y se detendrán: {links}.",
  "sync.links.confirm.revoke_yes": "Revocarla",
  "sync.links.confirm.remove_title": "¿Quitar este enlace?",
  "sync.links.confirm.remove":
    "No se copiará nada más hacia ni desde {name}, y la clave de la otra instalación se olvida aquí. Los registros ya copiados permanecen en ambas instalaciones.",
  "sync.links.confirm.remove_yes": "Quitarlo",
  "sync.conflicts.title": "Conflictos de sincronización",
  "sync.conflicts.lead":
    "Cuando un registro de un conjunto sincronizado cambió tanto aquí como en la otra instalación desde la última vez que coincidieron, la sincronización no copia ninguno sobre el otro y lo retiene aquí. Compare las dos versiones y elija cuál conservar: la próxima ejecución del enlace la copiará sobre la otra, siempre que ninguna haya vuelto a cambiar desde que las comparó.",
  "sync.conflicts.loading": "Cargando…",
  "sync.conflicts.loading_versions": "Leyendo ambas versiones…",
  "sync.conflicts.load_failed": "Esto no se pudo cargar. {problem}",
  "sync.conflicts.no_links":
    "Esta organización no tiene enlaces de sincronización, así que no hay nada que comparar.",
  "sync.conflicts.link": "Enlace de sincronización",
  "sync.conflicts.link_option": "{name} ({count} retenidos)",
  "sync.conflicts.held": "Registros cambiados aquí y en {other}",
  "sync.conflicts.none": "No hay nada retenido: ningún registro cambió en ambas instalaciones.",
  "sync.conflicts.caption":
    "Registros cambiados aquí y en {other} desde la última vez que coincidieron",
  "sync.conflicts.column.record": "Registro",
  "sync.conflicts.column.found": "Detectado (UTC)",
  "sync.conflicts.column.state": "Estado",
  "sync.conflicts.column.actions": "Acciones",
  "sync.conflicts.column.field": "Campo",
  "sync.conflicts.column.failures": "Ejecuciones fallidas",
  "sync.conflicts.column.reason": "Último motivo",
  "sync.conflicts.no_title": "Registro {id} (ya no está aquí)",
  "sync.conflicts.needs_choice": "Necesita que usted elija",
  "sync.conflicts.waiting_here":
    "Se conserva la versión de esta instalación: se enviará en la próxima ejecución",
  "sync.conflicts.waiting_there":
    "Se conserva la versión de {other}: se traerá aquí en la próxima ejecución",
  "sync.conflicts.compare": "Comparar las versiones de {record}",
  "sync.conflicts.compare_heading": "Las dos versiones de {record}",
  "sync.conflicts.this_install": "Esta instalación",
  "sync.conflicts.differences": "Los campos que difieren",
  "sync.conflicts.empty_value": "(vacío)",
  "sync.conflicts.unavailable":
    "La versión de {who} no se puede leer ahora ({reason}). Aún puede elegir, pero si puede, compare primero.",
  "sync.conflicts.unreadable": "La versión de {who} no se puede leer completa.",
  "sync.conflicts.deleted": "El registro se eliminó en {who}.",
  "sync.conflicts.changed_there":
    "El registro volvió a cambiar en {other} desde que la ejecución lo detectó. Una elección hecha ahora se descarta en la próxima ejecución, que mostrará el conflicto de nuevo con la versión nueva.",
  "sync.conflicts.keep_here": "Conservar la versión de esta instalación",
  "sync.conflicts.keep_there": "Conservar la versión de {other}",
  "sync.conflicts.one_way_pull":
    "Este enlace solo trae datos de {other}, así que la versión de esta instalación no se puede enviar allí.",
  "sync.conflicts.one_way_push":
    "Este enlace solo envía datos a {other}, así que su versión no se puede traer aquí.",
  "sync.conflicts.confirm.title": "¿Conservar esta versión?",
  "sync.conflicts.confirm.here":
    "En la próxima ejecución del enlace, la versión de esta instalación reemplaza la de {other}. La versión de allí queda en su historial.",
  "sync.conflicts.confirm.there":
    "En la próxima ejecución del enlace, la versión de {other} reemplaza la de aquí. La versión de esta instalación queda en el historial del registro.",
  "sync.conflicts.confirm.yes": "Conservarla",
  "sync.conflicts.kept_here":
    "Elegido. La versión de esta instalación irá a {other} en la próxima ejecución.",
  "sync.conflicts.kept_there":
    "Elegido. La versión de {other} vendrá aquí en la próxima ejecución.",
  "sync.conflicts.column.since": "En espera desde (UTC)",
  "sync.conflicts.rejected_here":
    "La versión de {other} se rechazó en la revisión aquí: necesita que usted elija",
  "sync.conflicts.rejected_there":
    "La versión de esta instalación se rechazó en la revisión en {other}: necesita que usted elija",
  "sync.conflicts.why_not_there":
    "La versión de {other} se rechazó en la revisión aquí, así que no se puede conservar desde esta pantalla. Para tomar parte de ella, edite el registro aquí.",
  "sync.conflicts.why_not_here":
    "La versión de esta instalación se rechazó en la revisión en {other}, así que no se puede volver a enviar. Cambie el registro aquí o conserve la versión de {other}.",
  "sync.conflicts.reviews": "Copias en espera de revisión",
  "sync.conflicts.no_reviews": "Ninguna copia espera revisión.",
  "sync.conflicts.reviews_caption":
    "Copias de registros publicados retenidas para aprobación, ya que la instalación que las recibe revisa esos cambios",
  "sync.conflicts.review_here":
    "En la cola de revisión de esta instalación. Se guardará aquí cuando alguien la apruebe.",
  "sync.conflicts.review_there":
    "En la cola de revisión de {other}. Se guardará allí cuando alguien la apruebe.",
  "sync.conflicts.review_busy":
    "Otro cambio de este registro espera revisión primero. La copia se ofrecerá de nuevo después.",
  "sync.conflicts.failing": "Copias que siguen fallando",
  "sync.conflicts.no_failures": "Ninguna copia está fallando.",
  "sync.conflicts.failing_caption": "Registros cuya copia hacia o desde {other} falló",
  "sync.conflicts.failures_excluded": "{count}, se omite hasta que se intente de nuevo",
  "sync.conflicts.retry": "Intentar de nuevo con {record}",
  "sync.conflicts.retried": "Se intentará de nuevo con {record} en la próxima ejecución.",
  "frame.nav.transcriptions": "Transcripciones",
  "transcribe.panel.title": "Transcripción por voluntarios",
  "transcribe.panel.open":
    "Abierto a la transcripción: {done} páginas hechas, {waiting} en espera de revisión.",
  "transcribe.panel.closed": "No está abierto a la transcripción.",
  "transcribe.panel.columns":
    "Columnas para las filas, una por línea (déjelo vacío para texto libre)",
  "transcribe.panel.do_open": "Abrir a la transcripción",
  "transcribe.panel.save_columns": "Guardar las columnas",
  "transcribe.panel.do_close": "Cerrar",
  "transcribe.queue.title": "Transcripciones",
  "transcribe.queue.lead":
    "Páginas que transcribieron los voluntarios. Al aprobar una, su texto pasa a ser el texto de la página.",
  "transcribe.queue.not_yours":
    "Solo quienes pueden publicar en este sitio revisan sus transcripciones.",
  "transcribe.queue.none": "No hay ninguna aquí.",
  "transcribe.queue.which": "Qué transcripciones",
  "transcribe.state.pending": "En espera",
  "transcribe.state.approved": "Aprobadas",
  "transcribe.state.rejected": "Rechazadas",
  "transcribe.card.page": "{title}, página {page}",
  "transcribe.card.from": "De {name}, {when}",
  "transcribe.card.note": "Nota (opcional)",
  "transcribe.card.public": "Mostrar el texto en el sitio público",
  "transcribe.card.approve": "Aprobar",
  "transcribe.card.reject": "Rechazar",
  "transcribe.card.approved": "Aprobada: el texto de la página está guardado.",
  "transcribe.card.rejected": "Rechazada.",
  "transcribe.card.image": "La página",
  "transcribe.card.current": "Su texto actual",
  "transcribe.card.no_text": "Esta página todavía no tiene texto.",
  "transcribe.card.sent": "Lo que envió el voluntario",
  "transcribe.card.open_file": "Abrir {name} para ver la página {page}",
  "transcribe.credits.title": "Voluntarios reconocidos",
  "transcribe.credits.none": "Todavía no hay voluntarios reconocidos.",
  "transcribe.credits.one": "{name}: {pages} páginas",
  "transcribe.erase.title": "Borrar el correo electrónico de un voluntario",
  "transcribe.erase.lead":
    "Cuando un voluntario lo pide, su dirección se quita de todas las páginas que envió a este sitio. Su texto, su nombre y su reconocimiento permanecen. Solo los administradores del sitio pueden hacerlo.",
  "transcribe.erase.email": "El correo electrónico del voluntario",
  "transcribe.erase.start": "Borrar esta dirección",
  "transcribe.erase.are_you_sure":
    "¿Borrar {email} de todas las páginas enviadas a este sitio? Esto no se puede deshacer.",
  "transcribe.erase.confirm": "Sí, borrarla",
  "transcribe.erase.cancel": "Cancelar",
  "transcribe.erase.done":
    "{count, plural, =0 {Ninguna página enviada aquí tenía esa dirección.} one {Se borró de # página.} other {Se borró de # páginas.}}",
  "transcribe.erase.not_permitted":
    "Solo los administradores del sitio pueden borrar la dirección de un voluntario.",
  "voices.title": "Registros de la comunidad",
  "voices.help":
    "Descripciones de este objeto hechas por otras personas: de una comunidad, una familia o una persona, en sus propias palabras. La página pública muestra cada una junto a la suya, con su crédito y sin mezclarlas, una vez revisada.",
  "voices.none": "Todavía no hay ninguno.",
  "voices.voice.community": "Una comunidad",
  "voices.voice.family": "Una familia",
  "voices.voice.person": "Una persona",
  "voices.by.community": "De la comunidad: {who}",
  "voices.by.family": "De la familia: {who}",
  "voices.by.person": "De {who}",
  "voices.author": "escrito por {who}",
  "voices.sent": "enviado mediante una invitación",
  "voices.dates": "Fechas: {dates}",
  "voices.names": "Nombres: {names}",
  "voices.staff_note": "Solo para el personal: {note}",
  "voices.contact": "Contacto, solo para el personal: {email}",
  "voices.under": "Bajo el protocolo cultural «{name}» ({access}).",
  "voices.not_shown":
    "Publicado, pero su protocolo cultural lo mantiene oculto al público por ahora. Solo lo ven los miembros con sesión iniciada que el protocolo permite, en su época del año; nada le indica a nadie más que está aquí.",
  "voices.protocol": "Protocolo cultural de «{title}»",
  "voices.protocol.none": "Ninguno: cualquiera puede verlo una vez publicado",
  "voices.field.voice": "De quién es la descripción",
  "voices.field.credit": "Crédito para",
  "voices.field.credit.help": "La comunidad, familia o persona, como debe aparecer en el sitio.",
  "voices.field.author": "Escrito por",
  "voices.field.title": "El título que le dan",
  "voices.field.description": "Su descripción",
  "voices.field.dates": "Fechas",
  "voices.field.dates.help": "En sus propias palabras.",
  "voices.field.names": "Nombres",
  "voices.field.names.help": "Personas, lugares o cosas que menciona, uno por línea.",
  "voices.field.language": "Idioma",
  "voices.field.language.help": "Su código corto, como en, es o haw.",
  "voices.field.staff_note": "Nota para el personal",
  "voices.field.staff_note.help":
    "Nunca es pública. Indique quién puede verlo y qué se acordó con quien lo entregó.",
  "voices.field.contact_email": "Correo electrónico de contacto",
  "voices.field.contact_email.help": "Nunca es público.",
  "voices.form.new": "Escribir uno",
  "voices.form.change": "Cambiar este registro de la comunidad",
  "voices.form.published":
    "Este está publicado. Al cambiar sus palabras se retira del sitio público hasta que se revise de nuevo.",
  "voices.submit": "Enviar a revisión",
  "voices.submit.of": "Enviar «{title}» a revisión",
  "voices.publish": "Publicar",
  "voices.publish.of": "Publicar «{title}»",
  "voices.return": "Devolver",
  "voices.return.of": "Devolver «{title}»",
  "voices.return.note": "Por qué se devuelve (se conserva en su historial)",
  "voices.withdraw": "Retirar",
  "voices.withdraw.of": "Retirar «{title}»",
  "voices.change": "Cambiar",
  "voices.change.of": "Cambiar «{title}»",
  "voices.remove": "Quitar",
  "voices.remove.of": "Quitar «{title}»",
  "voices.remove.ask": "¿Quitar «{title}»?",
  "voices.remove.help": "No se puede recuperar desde aquí.",
  "voices.done.save": "Se guardó «{title}».",
  "voices.done.submit": "«{title}» espera revisión.",
  "voices.done.publish": "Se publicó «{title}». El sitio público se actualiza de inmediato.",
  "voices.done.return": "Se devolvió «{title}».",
  "voices.done.withdraw": "Se retiró «{title}». Ya no está en el sitio público.",
  "voices.done.remove": "Se quitó «{title}».",
  "voices.done.protocol": "Guardado para «{title}». El sitio público se actualiza de inmediato.",
  "voices.invite.title": "Invitar a alguien a escribir el suyo",
  "voices.invite.help":
    "Esto crea un enlace que funciona una sola vez, durante 30 días. Quien lo abra escribe su propia descripción, que queda aquí en espera de revisión.",
  "voices.invite.invited": "A quién está invitando",
  "voices.invite.message": "Su mensaje para esa persona",
  "voices.invite.email": "Enviar el enlace por correo a",
  "voices.invite.email.help": "Déjelo vacío para copiar el enlace y enviarlo usted.",
  "voices.invite.make": "Crear el enlace",
  "voices.invite.made": "Un enlace para {who}. Cópielo ahora: se muestra solo esta vez.",
  "voices.invite.emailed":
    "El enlace se envió por correo a {who}. Es este, que se muestra solo esta vez.",
  "voices.invite.open": "Invitaciones abiertas",
  "voices.invite.until": "{who}, hasta {when}.",
  "voices.invite.ran_out": "{who}: venció el {when}.",
  "voices.invite.withdraw": "Retirar el enlace",
  "voices.invite.withdraw.of": "Retirar el enlace para {who}",
  "voices.invite.withdrawn": "El enlace para {who} ya no se abre.",
  "voices.problem.changed":
    "Alguien cambió esto mientras tanto, así que no se guardó nada. Recargue la página y revíselo de nuevo.",
  "voices.problem.publisher_only": "Solo alguien que pueda publicar este registro puede hacer eso.",
  "voices.problem.mail_not_set_up":
    "El correo no está configurado para Oculus, así que no se creó ningún enlace. Deje la dirección vacía, luego copie el enlace y envíelo usted.",
  "voices.problem.site_not_public":
    "Este sitio todavía no tiene una dirección pública aquí, así que el enlace no se puede enviar por correo.",
  "voices.problem.mail_failed":
    "No se pudo entregar el correo al servidor de correo, así que el enlace se retiró. Intente de nuevo en un momento.",
  "voices.waiting.title": "Registros de la comunidad en espera de revisión",
  "voices.waiting.help":
    "Descripciones de sus registros hechas por otras personas. Abra la pestaña Comunidad del registro para leer y publicar cada una.",
  "voices.waiting.sent": "«{title}», enviado por {who}, {when}",
  "voices.waiting.written": "«{title}», de {who}, {when}",
  "voices.from_message": "Iniciar un registro de la comunidad a partir de esto",
  "voices.from_message.note": "De un mensaje enviado en el sitio público, {when}.",
  "voices.from_message.done":
    "Hay un borrador de registro de la comunidad en {record}, con crédito para {name}. Léalo allí antes de enviarlo a revisión.",
  "audit.personnel.marked": "Agregó a {name} a las personas de {site}",
  "audit.personnel.changed": "Cambió el perfil público de {name} en {site}",
  "audit.personnel.listed": "Mostró a {name} entre las personas de {site}",
  "audit.personnel.unlisted": "Ocultó a {name} de las personas de {site}",
  "audit.personnel.unmarked": "Quitó a {name} de las personas de {site}",
  "audit.personnel.groups": "Cambió los grupos de personas en {site}",
  "audit.personnel.order": "Cambió el orden de las personas en {site}",
  "site_people.title": "Personas en el sitio",
  "site_people.lead":
    "Los archivistas, voluntarios, personal y miembros de la junta que nombra su sitio público. Agregar a alguien aquí no le da acceso a Oculus, y también se puede agregar a personas sin cuenta.",
  "site_people.none": "Todavía no hay nadie en la lista.",
  "site_people.add": "Agregar una persona",
  "site_people.change": "Cambiar a {name}",
  "site_people.change_short": "Cambiar",
  "site_people.save": "Guardar el perfil",
  "site_people.saved": "Se guardó {name}.",
  "site_people.group": "Grupo",
  "site_people.linked": "Vinculado a la cuenta de {name}, para que pueda cambiarlo por su cuenta",
  "site_people.listed": "Mostrar a esta persona en el sitio público",
  "site_people.is_listed": "En el sitio público.",
  "site_people.not_listed": "Oculto al público.",
  "site_people.showing": "Se muestra: {fields}.",
  "site_people.show": "Mostrar en el sitio público",
  "site_people.show_field": "Mostrar en el sitio público: {field}",
  "site_people.field.name": "Nombre",
  "site_people.field.title": "Título o cargo",
  "site_people.field.photo": "Foto",
  "site_people.field.biography": "Biografía breve",
  "site_people.field.expertise": "Áreas de trabajo o especialidad",
  "site_people.field.since": "Primer año de servicio",
  "site_people.field.until": "Último año de servicio",
  "site_people.field.years": "Años de servicio",
  "site_people.field.email": "Correo electrónico público",
  "site_people.field.phone": "Número de teléfono público",
  "site_people.field.website": "Sitio web",
  "site_people.name_help":
    "Se muestra con el grupo siempre que la persona esté en el sitio público. Todo lo de abajo se muestra solo si lo marca.",
  "site_people.photo_help":
    "Una de las imágenes propias del sitio, con su descripción. Agregue nuevas en Diseño, en la pestaña Medios.",
  "site_people.no_photo": "Sin foto",
  "site_people.photo_by_manager": "Un administrador del sitio puede agregar su foto.",
  "site_people.photo_there": "Un administrador del sitio agregó su foto.",
  "site_people.biography_help": "Deje una línea en blanco entre párrafos.",
  "site_people.expertise_help": "Una por línea.",
  "site_people.until_help": "Déjelo vacío mientras siga en servicio.",
  "site_people.contact_help":
    "Datos de contacto para el público. La dirección con la que alguien inicia sesión nunca se usa a menos que la escriba aquí y la marque.",
  "site_people.up": "Subir a {name}",
  "site_people.down": "Bajar a {name}",
  "site_people.ordered": "El orden está guardado.",
  "site_people.remove": "Quitar a {name}",
  "site_people.remove_title": "¿Quitar a {name} de las personas del sitio?",
  "site_people.remove_help":
    "Su perfil se elimina y sale del sitio público de inmediato. Su cuenta, si tiene una, queda como está. Para conservar el perfil, ocúltelo en su lugar.",
  "site_people.remove_confirm": "Quitar el perfil",
  "site_people.removed": "Se quitó a {name}.",
  "site_people.groups": "Grupos",
  "site_people.groups_help":
    "Los encabezados bajo los que se listan las personas, en este orden. Un grupo con personas se puede renombrar, pero no quitar.",
  "site_people.group_n": "Grupo {n, number}",
  "site_people.group_name": "Nombre para una persona",
  "site_people.group_plural": "Encabezado del grupo",
  "site_people.add_group": "Agregar un grupo",
  "site_people.remove_group": "Quitar {name}",
  "site_people.save_groups": "Guardar los grupos",
  "site_people.groups_saved": "Los grupos están guardados.",
  "site_people.on_person.title": "En el sitio público",
  "site_people.on_person.help":
    "Marque a esta persona como archivista, voluntario u otro grupo para listarla en el sitio público. Solo se usa su nombre; no le da acceso.",
  "site_people.on_person.site": "Qué sitio",
  "site_people.on_person.as": "Listarla como",
  "site_people.on_person.choose": "Elija un grupo",
  "site_people.on_person.mark": "Agregar a las personas del sitio",
  "site_people.on_person.marked": "Aparece en el sitio público como {group}.",
  "site_people.on_person.marked_hidden": "Tiene un perfil como {group}, oculto al público.",
  "site_people.on_person.open": "Abrir las personas del sitio",
  "my_profile.title": "Mi perfil público",
  "my_profile.lead":
    "Lo que el sitio público dice sobre usted. Su nombre y grupo se muestran mientras aparezca en la lista; todo lo demás se muestra solo si lo marca.",
  "my_profile.none": "Ningún sitio lo incluye. Un administrador del sitio puede agregarlo.",
  "my_profile.group": "En la lista como {group}.",
  "my_profile.hidden": "Oculto al público. Un administrador del sitio puede volver a mostrarlo.",
  "my_profile.saved": "Guardado.",
  "pages.block.personnel": "Personas",
  "pages.personnel.group": "Qué grupo (opcional)",
  "pages.personnel.group_help":
    "El nombre de un grupo, como Archivistas. Déjelo vacío para mostrar a todos, por grupo.",
  "pages.personnel.help": "Las personas que usted lista en Personas en el sitio, como tarjetas.",
  "audit.community_record.made": "Anotó un registro de la comunidad de {who} en {record}",
  "audit.community_record.received": "{who} envió un registro de la comunidad para {record}",
  "audit.community_record.changed": "Cambió el registro de la comunidad de {who} en {record}",
  "audit.community_record.submitted":
    "Envió a revisión el registro de la comunidad de {who} en {record}",
  "audit.community_record.published": "Publicó el registro de la comunidad de {who} en {record}",
  "audit.community_record.returned": "Devolvió el registro de la comunidad de {who} en {record}",
  "audit.community_record.withdrawn": "Retiró el registro de la comunidad de {who} en {record}",
  "audit.community_record.protocol_set":
    "Puso el registro de la comunidad de {who} en {record} bajo un protocolo cultural",
  "audit.community_record.protocol_cleared":
    "Quitó del protocolo cultural el registro de la comunidad de {who} en {record}",
  "audit.community_record.removed": "Quitó el registro de la comunidad de {who} de {record}",
  "audit.community_record.restored": "Restauró el registro de la comunidad de {who} en {record}",
  "audit.community_record.invited": "Invitó a {who} a describir {record}",
  "audit.community_record.invitation_withdrawn": "Retiró la invitación a {who} para {record}",
  "labels.record.title": "Etiquetas TK/BC",
  "labels.record.help":
    "Etiquetas de Local Contexts que una comunidad aplicó a este registro, y avisos colocados mientras aún no lo ha hecho. Informan; no ocultan nada (eso lo hace un protocolo cultural).",
  "labels.record.none": "No hay etiquetas ni avisos.",
  "labels.record.kind": "Etiqueta o aviso",
  "labels.record.community": "Comunidad",
  "labels.record.wording": "La redacción de la comunidad (opcional)",
  "labels.record.language": "Su idioma, como en (opcional)",
  "labels.record.add": "Agregar",
  "labels.record.remove": "Quitar {name}",
  "labels.record.saved": "Guardado.",
  "labels.hub.project": "ID del proyecto en Local Contexts Hub",
  "labels.hub.fetch": "Obtener del Hub",
  "labels.hub.found":
    "{count} etiquetas y avisos en «{title}». Usarlos reemplaza las etiquetas de este proyecto en el registro.",
  "labels.hub.use": "Usar estos",
  "labels.hub.unmatched": "No reconocidos, agréguelos a mano si es necesario: {names}",
  "labels.hub.off":
    "La obtención desde Local Contexts Hub no está configurada en este servidor: ingrese las etiquetas a mano.",
  "inventory.title": "Revisiones de inventario",
  "inventory.lead":
    "Compruebe lo que realmente hay en los estantes de {site}: liste lo que el depósito indica que está ahí, marque cada objeto como encontrado, encontrado en otro lugar o faltante, y conserve el resultado.",
  "inventory.start": "Iniciar un inventario",
  "inventory.name": "Nombre (por ejemplo, Sala de archivo, diciembre)",
  "inventory.what": "Qué revisar",
  "inventory.what_place": "Un lugar: una sala, estante o caja, con todo lo que contiene",
  "inventory.what_site": "Todo lo de este sitio que tenga un lugar",
  "inventory.what_set": "Un conjunto de registros guardado",
  "inventory.which_place": "Qué lugar",
  "inventory.which_set": "Qué conjunto",
  "inventory.start_button": "Iniciar el inventario",
  "inventory.past": "Inventarios",
  "inventory.none": "Todavía no hay inventarios.",
  "inventory.col_name": "Nombre",
  "inventory.col_state": "Estado",
  "inventory.col_found": "Encontrados en su lugar",
  "inventory.col_elsewhere": "Encontrados en otro lugar",
  "inventory.col_missing": "Faltantes",
  "inventory.col_waiting": "Sin revisar",
  "inventory.state_open": "Abierto",
  "inventory.state_finished": "Terminado",
  "inventory.flagged": "Marcados como faltantes",
  "inventory.flagged_none": "Nada está marcado como faltante.",
  "inventory.flagged_line": "faltante en {inventory} el {day}; registrado en {place}",
  "inventory.no_place": "sin lugar registrado",
  "inventory.deleted_record": "Un registro que se eliminó",
  "inventory.download_csv": "Descargar el informe (CSV)",
  "inventory.print": "Imprimir el informe",
  "inventory.csv_title": "Título",
  "inventory.csv_record": "ID del registro",
  "inventory.csv_outcome": "Encontrado",
  "inventory.csv_expected": "Dónde debería estar",
  "inventory.csv_found": "Dónde se encontró",
  "inventory.csv_note": "Nota",
  "inventory.csv_written": "Lugar anotado",
  "inventory.csv_yes": "Sí",
  "inventory.missing_flag":
    "Faltante desde el {day}; la revisión de inventario determinó que falta",
  "inventory.missing_flag_place": "Debería estar en {place}.",
  "inventory.missing_flag_until":
    "Sigue marcado como faltante hasta que un traslado o un inventario posterior lo encuentre.",
  "inventory.missing_pill": "Faltante desde el {day}",
  "inventory.back": "Todos los inventarios",
  "inventory.open_lead": "Iniciado el {day}. Marque cada objeto a medida que lo encuentre.",
  "inventory.finished_lead": "Terminado el {day}. Este es el informe; no se puede cambiar.",
  "inventory.of_place": "Lugar revisado: {place}.",
  "inventory.counts":
    "Encontrados en su lugar: {found}. Encontrados en otro lugar: {elsewhere}. Faltantes: {missing}. Sin revisar: {waiting}.",
  "inventory.skipped":
    "Registros omitidos porque pertenecen a otro sitio, están fuera de la organización o no se pueden ver: {count}.",
  "inventory.mark_found": "Marcar objetos encontrados",
  "inventory.place_first":
    "Primero elija el lugar donde se encuentra o escanee su código de barras.",
  "inventory.said_found": "Encontrado en su lugar: {what}.",
  "inventory.said_elsewhere": "Encontrado: {what}. El depósito lo tiene en {expected}.",
  "inventory.said_place": "Está en {place}.",
  "inventory.camera_start": "Escanear con la cámara",
  "inventory.camera_stop": "Detener la cámara",
  "inventory.camera_picture": "Lo que ve la cámara",
  "inventory.camera_help":
    "Sostenga un código de barras o código QR frente a la cámara. Escanee un lugar para indicar dónde está y luego cada objeto que hay en él.",
  "inventory.camera_refused":
    "No se puede usar la cámara: permítala para este sitio en la configuración del navegador o escriba el número.",
  "inventory.camera_none":
    "Este navegador no puede leer códigos de barras con la cámara (Chrome en un teléfono Android sí puede). Escriba el número o use un escáner.",
  "inventory.where_are_you": "El lugar donde se encuentra",
  "inventory.scan_form": "Escanear un objeto",
  "inventory.scan_label":
    "Escanee o escriba un número de ID o título (o escanee el código de barras de un lugar para cambiar dónde está)",
  "inventory.scan_button": "Encontrado aquí",
  "inventory.choices": "Registros coincidentes",
  "inventory.nothing_found": "Nada en este sitio coincide con {code}.",
  "inventory.outcome_pending": "Sin revisar",
  "inventory.outcome_in_place": "Encontrado en su lugar",
  "inventory.outcome_elsewhere": "Encontrado en otro lugar",
  "inventory.outcome_missing": "Faltante",
  "inventory.line_expected": "registrado en {expected}",
  "inventory.line_elsewhere": "registrado en {expected}, encontrado en {found}",
  "inventory.written_down": "Se anotó el nuevo lugar.",
  "inventory.mark_missing": "Marcar {what} como faltante",
  "inventory.undo": "Deshacer la marca en {what}",
  "inventory.finish": "Terminar el inventario",
  "inventory.finish_help":
    "Al terminar, todo lo no encontrado se marca como faltante y el inventario se conserva tal como está, con su fecha y quién lo hizo.",
  "inventory.apply_moves":
    "Anotar como traslados de almacenamiento los lugares donde se encontraron objetos en otro sitio",
  "inventory.finish_button": "Terminar",
  "inventory.finish_confirm_title": "¿Terminar este inventario?",
  "inventory.finish_confirm_text":
    "Se marcarán como faltantes {waiting} objetos sin revisar y se informarán {elsewhere} encontrados en otro lugar. No se puede volver a abrir.",
  "inventory.finish_confirm": "Terminar el inventario",
  "preservation.history.archivematica":
    "En el Archivematica de la organización: AIP {aip}, su archivo {file}, vinculado el {when, date, medium}.",
  "preservation.history.archivematica_dip": "Copia de acceso (DIP): {dip}.",
  "preservation.archivematica.tab": "Archivematica",
  "preservation.archivematica.title": "Archivematica",
  "preservation.archivematica.lead":
    "Envíe bolsas terminadas (desde la pestaña Bolsas) al Archivematica de su organización. Oculus copia una bolsa en la carpeta de transferencia como bolsa comprimida, inicia la transferencia con su configuración de procesamiento, la sigue y, cuando Archivematica ha almacenado el AIP, vincula cada archivo con el archivo que Archivematica conserva de él y con la copia de acceso (DIP) cuando la hay. Tarda unos minutos en comenzar; el trabajo de Archivematica puede tardar mucho más.",
  "preservation.archivematica.not_permitted":
    "Solo los administradores del sistema pueden configurar Archivematica.",
  "preservation.archivematica.unreadable":
    "No se pudo leer la configuración de Archivematica: {problem}",
  "preservation.archivematica.reauth":
    "Vuelva a escribir su contraseña para cambiar la configuración de Archivematica o enviar una bolsa.",
  "preservation.archivematica.no_hosts":
    "Este servidor todavía no puede conectarse a ningún Archivematica: su operador indica los hosts del Dashboard y del Storage Service en OCULUS_ARCHIVEMATICA_HOSTS.",
  "preservation.archivematica.hosts": "Hosts a los que este servidor puede conectarse: {hosts}.",
  "preservation.archivematica.private_allowed": "Se permiten direcciones en redes privadas.",
  "preservation.archivematica.folder_shared":
    "No se puede enviar ninguna bolsa: el Archivematica de otra organización lee la misma carpeta de transferencia, así que podría leer las bolsas de esta organización. El operador del servidor asigna a cada organización su propia carpeta.",
  "preservation.archivematica.own_folder_setting":
    "Para darle a esta organización la suya, el operador configura, con la ruta completa de esa carpeta:",
  "preservation.archivematica.own_folder":
    "Las bolsas van a la carpeta de transferencia propia de esta organización, así que la ruta en la ubicación de arriba es la de esa carpeta.",
  "preservation.archivematica.already_sent":
    "Esta bolsa ya se había enviado. Revise la lista de nuevo y confirme para enviarla por segunda vez.",
  "preservation.archivematica.again.title": "¿Enviar esta bolsa de nuevo?",
  "preservation.archivematica.again.done":
    "Archivematica ya tiene esta bolsa, enviada {when}, como el paquete {aip}. Enviarla de nuevo crea allí un segundo paquete con los mismos archivos; no reemplaza nada.",
  "preservation.archivematica.again.maybe":
    "Esta bolsa se envió {when} y puede haber llegado a Archivematica: revise primero su panel. Enviarla de nuevo puede crear allí un segundo paquete con los mismos archivos.",
  "preservation.archivematica.again.yes": "Enviarla de nuevo",
  "preservation.archivematica.sent_before": "Enviada antes, {when}",
  "preservation.archivematica.folder_problem":
    "No se puede usar la carpeta de transferencia ({code}): el operador del servidor configura OCULUS_ARCHIVEMATICA_TRANSFER_DIR con una carpeta que Archivematica lee mediante una ubicación de origen de transferencias.",
  "preservation.archivematica.settings_title": "Su Archivematica",
  "preservation.archivematica.enabled": "Enviar bolsas a este Archivematica",
  "preservation.archivematica.dashboard_url": "Dirección del Dashboard (https://…)",
  "preservation.archivematica.dashboard_user": "Nombre de usuario del Dashboard",
  "preservation.archivematica.dashboard_key": "Clave API del Dashboard",
  "preservation.archivematica.storage_url": "Dirección del Storage Service (https://…)",
  "preservation.archivematica.storage_user": "Nombre de usuario del Storage Service",
  "preservation.archivematica.storage_key": "Clave API del Storage Service",
  "preservation.archivematica.location_uuid": "UUID de la ubicación de origen de transferencias",
  "preservation.archivematica.location_path":
    "La ruta de la carpeta de transferencia dentro de esa ubicación (vacía si es la ubicación misma)",
  "preservation.archivematica.processing_config": "Configuración de procesamiento",
  "preservation.archivematica.key_saved":
    "Guardada, termina en {hint}; déjelo vacío para conservarla",
  "preservation.archivematica.save": "Guardar",
  "preservation.archivematica.saved": "Guardado.",
  "preservation.archivematica.conflict":
    "Alguien cambió esta configuración desde que usted la abrió. Recargue la página e intente de nuevo.",
  "preservation.archivematica.two_step":
    "Para esto se necesita un método de inicio de sesión en dos pasos activo en su cuenta: configure uno primero.",
  "preservation.archivematica.send_title": "Enviar una bolsa",
  "preservation.archivematica.send_unavailable":
    "Configure y active Archivematica (y pida al operador que establezca la carpeta de transferencia) para enviar bolsas.",
  "preservation.archivematica.no_bags":
    "Todavía no hay bolsas terminadas: cree una en la pestaña Bolsas.",
  "preservation.archivematica.contents_public": "(lo que ve el público)",
  "preservation.archivematica.contents_full": "(todo)",
  "preservation.archivematica.send": "Enviar a Archivematica",
  "preservation.archivematica.asked": "Solicitado. La bolsa se enviará en pocos minutos.",
  "preservation.archivematica.one_at_a_time":
    "Se envía una bolsa a la vez: podrá enviar otra cuando esta termine.",
  "preservation.archivematica.list_title": "Bolsas enviadas",
  "preservation.archivematica.none": "Todavía no se han enviado bolsas.",
  "preservation.archivematica.asked_at": "solicitada el {when, date, medium}.",
  "preservation.archivematica.state.copying": "copiándose en la carpeta de transferencia",
  "preservation.archivematica.state.sending": "enviándose",
  "preservation.archivematica.state.transferring": "Archivematica está revisando la transferencia",
  "preservation.archivematica.state.ingesting": "Archivematica está creando el AIP",
  "preservation.archivematica.state.linking": "el AIP está almacenado; vinculando los archivos",
  "preservation.archivematica.state.done": "terminada",
  "preservation.archivematica.state.failed": "detenida",
  "preservation.archivematica.waiting_for_person":
    "Archivematica está esperando que alguien tome una decisión en su panel.",
  "preservation.archivematica.failed_row": "Motivo: {code}.",
  "preservation.archivematica.done_row":
    "{linked, plural, one {# archivo vinculado} other {# archivos vinculados}} de {sent, plural, one {# enviado} other {# enviados}}.",
  "preservation.archivematica.aip": "AIP:",
  "preservation.archivematica.dip": "DIP:",
  "preservation.archivematica.looking_for_dip":
    "Todavía no hay copia de acceso (DIP); Oculus la busca durante 30 días.",
  "wizard.first_time.toggle": "¿Cataloga por primera vez? Explicar cada paso en palabras sencillas",
  "wizard.first_time.toggle_help":
    "Cada paso dice para qué sirve y da un ejemplo. Puede desactivar esto en cualquier momento.",
  "wizard.first_time.whats_this": "¿Qué es esto?",
  "wizard.first_time.example": "Por ejemplo: {example}",
  "wizard.first_time.archival_name": "Los archivistas lo llaman: {name}",
  "wizard.first_time.optional":
    "Opcional. Omítalo si no está seguro: alguien del personal puede agregarlo después.",
  "wizard.first_time.steps": "Los pasos",
  "wizard.first_time.current": "{name} (este paso)",
  "wizard.first_time.summary": "Esto es lo que nos dijo",
  "wizard.first_time.summary_lead":
    "Léalo completo. Elija Editar junto a cualquier cosa para cambiarla. No se guarda nada hasta que elija Guardar.",
  "wizard.first_time.expert_question": "Más detalles para archivistas con experiencia",
  "wizard.first_time.expert_why":
    "Estos detalles siguen las reglas que usan los archivistas. Alguien del personal puede agregarlos después, así que la mayoría deja esto desactivado.",
  "wizard.first_time.expert_show": "Mostrar los detalles para archivistas con experiencia",
  "wizard.first_time.expert_on": "Mostrados",
  "wizard.first_time.expert_off": "Se dejan para alguien del personal",
  "wizard.term.search": "Escriba unas palabras comunes",
  "wizard.term.search_help":
    "Por ejemplo: barcos de pesca, un pícnic de la iglesia, la tormenta de 1900.",
  "wizard.term.find": "Buscar palabras coincidentes",
  "wizard.term.finding": "Buscando…",
  "wizard.term.suggestions": "Palabras coincidentes: elija una",
  "wizard.term.used": "Ya se usan en este sitio",
  "wizard.term.starters": "Opciones comunes",
  "wizard.term.none": "No hubo coincidencias. Pruebe otras palabras o use las suyas.",
  "wizard.term.use_own": "Usar mis propias palabras",
  "wizard.term.own_note":
    "Sus palabras se conservan tal como están, y alguien del personal las relaciona después con las palabras normalizadas.",
  "wizard.term.chosen": "Elegido",
  "wizard.term.remove": "Quitar {label}",
  "wizard.term.remove_button": "Quitar",
  "wizard.term.problem": "La búsqueda no respondió. Use sus propias palabras por ahora.",
  "wizard.term.no_lookup":
    "Escriba las palabras que usaría para describirlo. Alguien del personal las relaciona después con las palabras normalizadas.",
  "wizard.plain.item_kind.question": "¿Qué tipo de cosa es?",
  "wizard.plain.item_kind.why": "Determina qué preguntas vienen después.",
  "wizard.plain.item_kind.explain":
    "Elija el tipo que mejor corresponda: una fotografía, una carta u otro papel, un objeto, un libro, una grabación. Si ninguno corresponde, elija No estoy seguro.",
  "wizard.plain.item_kind.example":
    "Una imagen impresa en papel es una fotografía, aunque esté en un álbum.",
  "wizard.plain.item_title.question": "Póngale un nombre corto",
  "wizard.plain.item_title.why": "Con ese nombre la gente lo verá en las listas y búsquedas.",
  "wizard.plain.item_title.explain":
    "Diga qué es en pocas palabras, como se lo diría a un amigo. Puede mejorarlo después. Una vez publicado el registro, cualquiera puede leerlo.",
  "wizard.plain.item_title.example": "Barcos camaroneros en el muelle de Dickinson Bayou",
  "wizard.plain.item_files.question": "Agregue una foto o un escaneo",
  "wizard.plain.item_files.why":
    "Una imagen permite que la gente lo vea sin manipular el original.",
  "wizard.plain.item_files.explain":
    "Tome una foto con su teléfono o elija archivos que ya estén en este dispositivo. Si tiene un montón de fotos, elíjalas todas y cree un objeto para cada una.",
  "wizard.plain.item_files.example":
    "Una foto de teléfono del frente de una postal y luego otra del reverso.",
  "wizard.plain.person_kind.question": "¿Es una persona, una familia o un grupo?",
  "wizard.plain.person_kind.why":
    "Los nombres de personas, familias y grupos se escriben de forma diferente.",
  "wizard.plain.person_kind.explain":
    "Elija una organización para un negocio, iglesia, club o escuela, y una familia para todo un hogar.",
  "wizard.plain.person_kind.example":
    "El Departamento de Bomberos Voluntarios de Dickinson es una organización.",
  "wizard.plain.person_name.question": "¿Cuál es su nombre?",
  "wizard.plain.person_name.why": "Todo lo que los mencione se vinculará a este nombre.",
  "wizard.plain.person_name.explain":
    "Escriba el nombre por partes; Oculus las ordena como lo hacen las bibliotecas, con el apellido primero. Omita lo que no sepa.",
  "wizard.plain.person_name.example": "Nombre Mary, apellido Smith, nacida en 1890.",
  "wizard.plain.person_dates.question": "¿Cuándo vivió o cuándo existió?",
  "wizard.plain.person_dates.why": "Las fechas distinguen a las personas con el mismo nombre.",
  "wizard.plain.person_dates.explain":
    "Años de nacimiento y muerte de una persona, o de fundación y cierre de un grupo. Los años aproximados sirven; no ponga la fecha de nacimiento de una persona viva.",
  "wizard.plain.person_dates.example": "1880 a 1950; alrededor de 1900 a 1962.",
  "wizard.plain.subject.question": "Temas: ¿de qué trata este objeto?",
  "wizard.plain.subject.why": "Los temas permiten encontrar todo lo que trata sobre lo mismo.",
  "wizard.plain.subject.explain":
    "Escriba unas palabras comunes sobre lo que muestra o de lo que trata y elija entre lo que Oculus sugiere. Si nada sirve, use sus propias palabras: alguien del personal las relaciona después.",
  "wizard.plain.subject.example":
    "Una foto de una inundación de 1915: inundaciones y el nombre del pueblo.",
  "wizard.plain.genre.question": "¿Qué forma tiene?",
  "wizard.plain.genre.why":
    "La forma permite encontrar todas las postales, todos los mapas, todos los diarios.",
  "wizard.plain.genre.explain":
    "Diga qué tipo de cosa es físicamente o para qué se hizo, no lo que muestra.",
  "wizard.plain.genre.example": "Postales; Diarios; Mapas.",
  "wizard.plain.description.question": "Descríbalo en unas pocas oraciones",
  "wizard.plain.description.why": "Esto es lo que la mayoría lee primero.",
  "wizard.plain.description.explain":
    "Diga lo que ve o lo que dice, quién o qué aparece y todo lo que sepa al respecto. Lo mejor son oraciones sencillas. Indique cuando esté suponiendo.",
  "wizard.plain.description.example":
    "Tres hombres están de pie en la cubierta de un barco camaronero. Un letrero en la cabina dice Mary Ann. Probablemente tomada en la década de 1950.",
  "wizard.plain.date.question": "¿Cuándo se hizo?",
  "wizard.plain.date.why": "Las fechas permiten encontrar cosas de la misma época.",
  "wizard.plain.date.explain":
    "No se necesita una fecha exacta. Si no está seguro, dígalo con palabras abajo, como alrededor de 1920 o la década de 1950, y Oculus escribe la fecha por usted.",
  "wizard.plain.date.example": "Alrededor de 1920; la década de 1950; 5 de junio de 1920.",
  "wizard.plain.creator.question": "¿Quién lo hizo?",
  "wizard.plain.creator.why": "Vincular al autor mantiene reunido todo lo que hizo.",
  "wizard.plain.creator.explain":
    "El fotógrafo, escritor, artista o fabricante, si alguien lo sabe. Empiece a escribir el nombre y elíjalo si ya está aquí.",
  "wizard.plain.creator.example": "El sello del estudio al reverso dice Smith Studio, Galveston.",
  "wizard.plain.storage.question": "¿Dónde se guarda el original?",
  "wizard.plain.storage.why": "Así la siguiente persona lo encuentra en el estante.",
  "wizard.plain.storage.explain":
    "Anote la sala, el estante y la caja, como estén etiquetados. Esto nunca se muestra al público.",
  "wizard.plain.storage.example": "Cuarto de atrás, estante 3, caja 12.",
  "wizard.plain.place.question": "¿De dónde es o qué lugar muestra?",
  "wizard.plain.place.why": "Los lugares permiten encontrar todo sobre su pueblo o calle.",
  "wizard.plain.place.explain":
    "El pueblo, calle o edificio que muestra o del que proviene. Empiece por el lugar más exacto que conozca.",
  "wizard.plain.place.example": "Dickinson, Texas; la antigua estación del ferrocarril.",
  "wizard.plain.rights.question": "¿Quién puede usarlo y cómo?",
  "wizard.plain.rights.why": "Determina si se puede publicar en línea y copiar.",
  "wizard.plain.rights.explain":
    "Elija la opción que coincida con lo que sabe. Si no sabe quién tiene los derechos de autor, elija la que dice que se desconoce u omítalo para alguien del personal.",
  "wizard.plain.rights.example":
    "Una foto familiar de la década de 1940 cuyo fotógrafo se desconoce.",
  "wizard.plain.extent.question": "¿Qué tamaño tiene o cuánto hay?",
  "wizard.plain.extent.why":
    "El tamaño ayuda a las personas a saber qué esperar y al personal a saber dónde cabe.",
  "wizard.plain.extent.explain": "Mídalo o cuente las páginas o piezas. Indique la unidad.",
  "wizard.plain.extent.example": "8 x 10 pulgadas; 1 álbum, 42 páginas.",
  "wizard.plain.material.question": "¿De qué está hecho?",
  "wizard.plain.material.why":
    "Los materiales ayudan con su cuidado y a encontrar cosas similares.",
  "wizard.plain.material.explain":
    "Diga de qué está hecho o sobre qué está impreso, hasta donde pueda saberlo.",
  "wizard.plain.material.example": "Impresión en blanco y negro sobre papel; hierro fundido.",
  "wizard.plain.source.question": "¿Cómo llegó a nosotros?",
  "wizard.plain.source.why":
    "Es el comienzo de la historia del objeto y deja constancia de lo que se prometió a quien lo entregó.",
  "wizard.plain.source.explain":
    "Quién lo donó o prestó y cuándo, si lo sabe. Si simplemente se encontró en la colección, dígalo.",
  "wizard.plain.source.example": "Donado por la familia Jones en 1998.",
  "wizard.plain.language.question": "¿En qué idioma está?",
  "wizard.plain.language.why": "Las personas buscan cosas en su propio idioma.",
  "wizard.plain.language.explain":
    "El idioma de cualquier texto o voz que contenga. Déjelo vacío si no hay ninguno.",
  "wizard.plain.language.example": "Inglés; español.",
  "wizard.plain.item_title.example.fine_art": "Puerto al anochecer, óleo sobre lienzo",
  "wizard.plain.item_title.example.anthropology_archaeology":
    "Fragmento de cerámica con desgrasante de concha del sitio del bayou",
  "wizard.plain.item_title.example.natural_history":
    "Cangrejo azul, recolectado en la desembocadura del bayou",
  "wizard.plain.item_title.example.small_library":
    "Historia del ferrocarril de la Costa del Golfo, primera edición",
  "wizard.plain.description.example.fine_art":
    "Un pequeño óleo de barcos pesqueros bajo una luz anaranjada del atardecer, firmado abajo a la derecha.",
  "wizard.plain.description.example.anthropology_archaeology":
    "Un fragmento de borde con líneas incisas, hallado en el segundo pozo de sondeo, con carbón cerca.",
  "wizard.plain.description.example.natural_history":
    "Un cangrejo macho adulto, disecado, con ambas pinzas; le falta una pata.",
  "wizard.plain.description.example.small_library":
    "Una historia encuadernada del ferrocarril local, con mapas desplegables y la firma del autor.",
  "wizard.plain.creator.example.fine_art": "La firma del artista, abajo a la derecha: J. Invented.",
  "wizard.plain.creator.example.anthropology_archaeology":
    "Hecho por las personas que vivían en el sitio del bayou; autor desconocido.",
  "wizard.plain.creator.example.natural_history":
    "Recolectado por el estudio de campo del museo de 1978.",
  "wizard.plain.creator.example.small_library":
    "Escrito por un autor local inventado; impreso por una imprenta de Galveston.",
  "wizard.plain.material.example.fine_art": "Óleo sobre lienzo; bronce sobre base de mármol.",
  "wizard.plain.material.example.anthropology_archaeology": "Arcilla cocida con concha triturada.",
  "wizard.plain.material.example.natural_history": "Espécimen disecado; en alcohol.",
  "wizard.plain.material.example.small_library": "Encuadernación en tela; rústica.",
  "wizard.plain.extent.example.fine_art": "24 x 36 pulgadas, enmarcado.",
  "wizard.plain.extent.example.anthropology_archaeology": "1 fragmento, de 5 cm de ancho.",
  "wizard.plain.extent.example.natural_history": "1 espécimen, de 14 cm de ancho en el caparazón.",
  "wizard.plain.extent.example.small_library": "1 volumen, 312 páginas.",
  "wizard.plain.date.example.fine_art": "Pintado hacia 1935; década de 1960.",
  "wizard.plain.date.example.anthropology_archaeology":
    "Excavado en junio de 1987; hecho aproximadamente entre los años 800 y 1200 d. C.",
  "wizard.plain.date.example.natural_history": "Recolectado el 12 de mayo de 1978.",
  "wizard.plain.date.example.small_library": "Publicado en 1922; reimpreso en 1950.",
  "wizard.plain.subject.example.fine_art": "Un paisaje marino: puertos, barcos, atardeceres.",
  "wizard.plain.subject.example.anthropology_archaeology":
    "Cerámica; concheros; el nombre del sitio.",
  "wizard.plain.subject.example.natural_history":
    "Cangrejos; estuarios; el lugar donde se encontró.",
  "wizard.plain.subject.example.small_library": "Ferrocarriles; la historia del pueblo.",
  "wizard.plain.place.example.fine_art": "Pintado en el puerto de Galveston, Texas.",
  "wizard.plain.place.example.anthropology_archaeology":
    "El sitio del bayou, pozo de sondeo 2, a 40 cm de profundidad.",
  "wizard.plain.place.example.natural_history":
    "Desembocadura del bayou, condado de Galveston, Texas.",
  "wizard.plain.place.example.small_library": "Publicado en Houston, Texas.",
  "wizard.plain.history.question": "¿Qué sabe sobre su vida o su historia?",
  "wizard.plain.history.why":
    "Unas pocas líneas ayudan a distinguirla de otras con el mismo nombre.",
  "wizard.plain.history.explain":
    "Cuándo y dónde vivió o trabajó y qué hizo. Bastan unas pocas oraciones.",
  "wizard.plain.history.example": "Tuvo una tienda de comestibles en Main Street de 1920 a 1955.",
  "wizard.plain.occupation.question": "¿En qué trabajaba?",
  "wizard.plain.occupation.why": "Las personas suelen buscar por oficio o función.",
  "wizard.plain.occupation.explain": "Su empleo, oficio o función, en palabras cotidianas.",
  "wizard.plain.occupation.example": "Camaronero; maestra de escuela.",
  "wizard.plain.identifier.question": "Un número o código para identificarlo",
  "wizard.plain.identifier.why":
    "Los números vinculan el registro con las etiquetas y otros sistemas.",
  "wizard.plain.identifier.explain":
    "Solo si el objeto ya tiene un número escrito o alguien del personal le dio uno. Si no, déjelo: el personal los agrega.",
  "wizard.plain.identifier.example": "1998.12.4, escrito al dorso con lápiz.",
  "wizard.plain.expert_detail.question": "Un detalle para archivistas con experiencia",
  "wizard.plain.expert_detail.why":
    "Sigue las reglas que usan los archivistas para describir colecciones.",
  "wizard.plain.expert_detail.explain":
    "Complételo solo si conoce estas reglas o alguien del personal le dijo qué escribir. Si no, déjelo vacío: lo completa el personal.",
  "wizard.plain.expert_detail.example":
    "Unidad documental, para una fotografía descrita por separado.",
  "wizard.plain.notes.question": "¿Algo más que anotar?",
  "wizard.plain.notes.why": "Las notas conservan lo que usted sabe y no cabe en ningún otro lugar.",
  "wizard.plain.notes.explain":
    "Las notas son para el personal y no se muestran al público a menos que el personal lo decida.",
  "wizard.plain.notes.example":
    "La esquina está rota; la donante dice que el hombre de la izquierda es su abuelo.",
  "wizard.add_item.files_question": "Agregar una foto o escaneo",
  "wizard.add_item.files_why":
    "Una foto o escaneo permite ver el objeto sin manipularlo. También puede agregarlo más tarde desde el registro.",
  "wizard.add_item.choose_files": "Elegir fotos o archivos",
  "wizard.add_item.take_photo": "Tomar una foto",
  "wizard.add_item.choose_folder": "Elegir una carpeta",
  "wizard.add_item.chosen_files": "Archivos elegidos",
  "wizard.add_item.remove_file": "Quitar {name}",
  "wizard.add_item.batch": "Crear un objeto separado por cada foto",
  "wizard.add_item.batch_help":
    "Para un montón de fotos: cada una se convierte en su propio objeto en borrador con estas respuestas, numerado 1, 2, 3 después del nombre.",
  "wizard.add_item.files_lost":
    "Antes {count, plural, one {eligió # archivo} other {eligió # archivos}} ({names}). Los archivos no se conservan con un asistente sin terminar: elíjalos de nuevo.",
  "wizard.add_item.files_answer": "{count, plural, one {# archivo} other {# archivos}}: {names}",
  "wizard.add_item.files_answer_batch":
    "{count, plural, one {# archivo} other {# archivos}}, un objeto cada uno: {names}",
  "wizard.add_item.batch_title": "{title} ({n} de {total})",
  "wizard.add_item.batch_saved": "{count, plural, one {# objeto} other {# objetos}}",
  "wizard.add_item.saved_draft": "un registro en borrador",
  "wizard.add_item.saved_drafts": "registros en borrador",
  "wizard.add_item.saved_for_approval_many": "registros enviados para aprobación",
  "wizard.add_item.files_failed":
    "{what}; no se pudieron agregar {names}: abra el registro y agréguelos desde Archivos",
  "wizard.add_item.batch_stopped":
    "{done, plural, one {Se guardó # objeto} other {Se guardaron # objetos}} antes de este problema; las fotos que siguen en la lista son las que faltan. {problem}",
  "wizard.add_item.date_note": "guardado como nota: {note}",
  "admin.wizard.deed_form.title": "Crear un formulario de escritura de donación",
  "admin.wizard.deed_form.no_rights":
    "Solo los administradores del sistema y los gestores de donantes pueden crear formularios de escritura. Pídaselo a uno de ellos.",
  "admin.wizard.deed_form.lead":
    "Parta de un modelo inicial o de una copia propia, elija qué se le pregunta al donante y guárdelo como borrador. Nada llega a un donante hasta que la persona que aprueba la redacción de las escrituras lo haya aprobado.",
  "admin.wizard.deed_form.start_from": "Empezar desde",
  "admin.wizard.deed_form.name": "Nombre del formulario",
  "admin.wizard.deed_form.no_organization":
    "El nombre de su organización todavía no está definido. Defínalo en la configuración de su organización.",
  "admin.wizard.deed_form.organization_is": "El formulario dirá que se entrega a {name}.",
  "admin.wizard.deed_form.restrictions": "Incluir la pregunta sobre restricciones",
  "admin.wizard.deed_form.disposal": "Incluir la pregunta sobre los objetos que no conserve",
  "admin.wizard.deed_form.copyright": "¿Quién conserva los derechos de autor?",
  "admin.wizard.deed_form.preview_as": "Mostrar el formulario",
  "admin.wizard.deed_form.preview_phone": "En un teléfono",
  "admin.wizard.deed_form.preview_paper": "Impreso",
  "admin.wizard.deed_form.preview_phone_label": "El formulario en el teléfono de un donante",
  "admin.wizard.deed_form.preview_paper_label": "El formulario como página impresa",
  "admin.wizard.deed_form.preview_conditional": "(se muestra solo con algunas respuestas)",
  "admin.wizard.deed_form.preview_pdf_note":
    "El PDF se genera solo con la redacción aprobada, por lo que aparece en la página del formulario una vez aprobada la redacción.",
  "admin.wizard.deed_form.preview_failed": "No se pudo mostrar la vista previa: {problem}",
  "admin.wizard.deed_form.ready":
    "Elija Siguiente para revisar sus respuestas y luego guarde el formulario como borrador.",
  "admin.wizard.donation.take_photo": "Tomar una foto",
  "admin.wizard.donation.choose_photos": "Elegir fotos",
  "admin.wizard.donation.photos": "Fotos para adjuntar",
  "admin.wizard.donation.photos_lost":
    "{count, plural, one {Antes se eligió una foto ({names}), pero las fotos no se conservan con un asistente sin terminar: tómela o elíjala de nuevo.} other {Antes se eligieron # fotos ({names}), pero las fotos no se conservan con un asistente sin terminar: tómelas o elíjalas de nuevo.}}",
  "admin.wizard.donation.photos_failed":
    "{count, plural, one {No se adjuntó una foto ({names}): agréguela en la página del ingreso.} other {No se adjuntaron # fotos ({names}): agréguelas en la página del ingreso.}}",
  "admin.wizard.donation.deed_now": "Obtener ahora la firma de la escritura de donación",
  "admin.wizard.donation.title": "Registrar una donación",
  "admin.wizard.donation.no_rights": "Su rol en este sitio no incluye registrar donaciones.",
  "admin.wizard.donation.lead":
    "Alguien trajo algo: quién, qué, si es una donación, un préstamo para estudio o está por decidir, y qué pidió el donante. Una donación pasa a ser un ingreso; los demás inician una recepción con recibo.",
  "admin.wizard.donation.chosen": "Elegido:",
  "admin.wizard.donation.find_donor": "Buscar al donante en el catálogo",
  "admin.wizard.donation.new_donor": "El donante aún no está en el catálogo: agréguelo primero",
  "admin.wizard.donation.thing": "Qué es (línea {n})",
  "admin.wizard.donation.how_many": "Cuántos (línea {n})",
  "admin.wizard.donation.remove_line": "Quitar la línea {n}",
  "admin.wizard.donation.add_line": "Agregar otra línea",
  "admin.wizard.donation.kind": "¿De qué se trata?",
  "admin.wizard.donation.arrived": "Llegó el",
  "admin.wizard.donation.goes_back": "Se devuelve a más tardar el",
  "admin.wizard.donation.decide_by": "Decidir a más tardar el",
  "admin.wizard.donation.restrictions": "Lo que pidió el donante",
  "admin.wizard.donation.number": "Número",
  "admin.wizard.donation.deed": "Escritura de donación",
  "admin.wizard.donation.no_deed_yet":
    "La escritura de donación se hace si más tarde decide aceptarlo como donación.",
  "admin.wizard.deed_gift.title": "Obtener la firma de una escritura de donación",
  "admin.wizard.deed_gift.no_rights":
    "Su rol en este sitio no incluye enlaces de donantes ni escrituras.",
  "admin.wizard.deed_gift.lead":
    "De un ingreso a una escritura firmada: qué ingreso y formulario, qué abarca la escritura y cómo firma el donante: un código QR en su teléfono, un enlace por correo, esta tableta o un formulario impreso que se escanea al devolverlo.",
  "admin.wizard.deed_gift.accessions_failed":
    "No se pudieron cargar los ingresos. Intente de nuevo en un momento.",
  "admin.wizard.deed_gift.chosen": "Elegido:",
  "admin.wizard.deed_gift.find_accession": "Buscar un ingreso por número o donante",
  "admin.wizard.deed_gift.none_waiting": "Ningún ingreso pendiente de escritura coincide.",
  "admin.wizard.deed_gift.choose": "Elegir",
  "admin.wizard.deed_gift.log_first":
    "La donación aún no es un ingreso: registre primero la donación",
  "admin.wizard.deed_gift.no_approved_form":
    "Todavía no hay ningún formulario de escritura de donación aprobado. Cree uno con Crear un formulario de escritura de donación y luego haga que lo aprueben.",
  "admin.wizard.deed_gift.form": "Formulario de escritura de donación",
  "admin.wizard.deed_gift.pick_accession_first": "Elija primero el ingreso.",
  "admin.wizard.deed_gift.accession_failed": "No se pudo cargar el ingreso.",
  "admin.wizard.deed_gift.nothing_listed":
    "El ingreso no indica nada de lo que llegó, así que la escritura quedaría vacía. Corrija primero el ingreso.",
  "admin.wizard.deed_gift.list": "Lo que abarca la escritura",
  "admin.wizard.deed_gift.list_help": "Una cosa en cada línea.",
  "admin.wizard.deed_gift.change_list": "Cambiar la lista",
  "admin.wizard.deed_gift.save_list": "Guardar la lista en el ingreso",
  "admin.wizard.deed_gift.keep_list": "Dejarla como estaba",
  "admin.wizard.deed_gift.list_saved": "Guardado en el ingreso.",
  "admin.wizard.deed_gift.list_stale":
    "Otra persona cambió este ingreso después de que usted lo abrió. Vuelva a cargar la página y haga el cambio de nuevo.",
  "admin.wizard.deed_gift.opened": "abierto el {day}",
  "admin.wizard.deed_gift.email_needed":
    "Agregue la dirección de correo electrónico del donante o elija otra forma de firmar.",
  "admin.wizard.deed_gift.how": "¿Cómo firmará el donante?",
  "admin.wizard.deed_gift.site": "Sitio cuyas páginas públicas abren el formulario",
  "admin.wizard.deed_gift.days": "Días que el enlace permanece abierto (de 1 a 30)",
  "admin.wizard.deed_gift.email": "La dirección de correo electrónico del donante",
  "admin.wizard.deed_gift.standing": "En qué punto está la escritura",
  "admin.wizard.deed_gift.not_marked_sent":
    "La escritura se envió, pero no se pudo marcar el ingreso como enviado. Márquelo en la pantalla de escritura del ingreso.",
  "admin.wizard.deed_gift.deed_is": "La escritura del ingreso está",
  "admin.wizard.deed_gift.printed_waiting":
    "Impresa y en espera de su escaneo. Adjunte abajo el escaneo firmado (pasa por el análisis antivirus), revíselo y marque la escritura como firmada.",
  "admin.wizard.deed_gift.check_and_mark": "Revisar el escaneo y marcar la escritura como firmada",
  "admin.wizard.deed_gift.address_gone":
    "La dirección del enlace se muestra una sola vez. Para mostrar el código QR de nuevo, cree un enlace nuevo; el anterior se retira.",
  "admin.wizard.deed_gift.emailed": "El enlace se envió por correo al donante.",
  "admin.wizard.deed_gift.qr_label": "Código QR que abre el formulario de escritura de donación",
  "admin.wizard.deed_gift.qr_help":
    "El donante lo escanea con la cámara de su teléfono. Solo contiene el enlace, que funciona una vez y caduca.",
  "admin.wizard.deed_gift.open_tablet": "Abrir el formulario en esta tableta",
  "admin.wizard.deed_gift.not_public":
    "Este sitio todavía no tiene una dirección pública aquí, así que solo se muestra la ruta del enlace.",
  "admin.wizard.deed_gift.copy": "Copiar el enlace",
  "admin.wizard.deed_gift.copied": "Copiado",
  "admin.wizard.deed_gift.send_again": "Enviar de nuevo",
  "admin.wizard.deed_gift.show_again": "Mostrar el código QR de nuevo",
  "admin.wizard.deed_gift.until": "abierto hasta",
  "admin.wizard.deed_gift.cancel_link": "Cancelar este enlace",
  "admin.wizard.deed_gift.state_signed": "Firmado",
  "admin.wizard.deed_gift.state_withdrawn": "Cancelado",
  "admin.wizard.deed_gift.state_expired": "Caducado",
  "admin.wizard.deed_gift.state_sent": "Enviado, aún sin firmar",
  "admin.wizard.reconcile.title": "Ordenar registros que lo necesitan",
  "admin.wizard.reconcile.lead":
    "Elija una cosa que buscar. Los registros se leen uno por uno; los que no tienen el problema se pasan por alto, y cada uno que lo tiene recibe la única pregunta que lo resuelve. Deténgase cuando quiera: nada se guarda hasta que usted lo indique.",
  "admin.wizard.reconcile.look_for": "¿Qué debo buscar?",
  "admin.wizard.reconcile.start": "Comenzar",
  "admin.wizard.reconcile.scope": "Dónde buscar",
  "admin.wizard.reconcile.which_set": "Qué conjunto guardado",
  "admin.wizard.reconcile.which_collection": "Qué colección",
  "admin.wizard.reconcile.choose": "Elegir…",
  "admin.wizard.reconcile.no_sets":
    "Todavía no tiene conjuntos guardados. Guarde uno primero desde la lista de registros.",
  "admin.wizard.reconcile.no_collections": "Este sitio todavía no tiene colecciones.",
  "admin.wizard.reconcile.names_help":
    "Los nombres escritos como texto simple se agrupan cuando probablemente son una misma persona, familia u organización, para que una sola respuesta vincule todos los registros del grupo. Cuando nadie aquí tiene todavía el nombre, puede agregarlos a partir de él.",
  "admin.wizard.reconcile.names_open": "Abrir Vincular nombres escritos",
  "admin.wizard.reconcile.progress": "Revisados: {looked}; ordenados: {fixed}.",
  "admin.wizard.reconcile.finished": "Eso es todo: no queda nada más que ordenar para esto.",
  "admin.wizard.reconcile.review_question":
    "Este borrador no se ha enviado a revisión. ¿Está listo para enviarse?",
  "admin.wizard.reconcile.duplicate_question":
    "Otro registro tiene el mismo título. Abra ambos y decida si son lo mismo:",
  "admin.wizard.reconcile.send": "Enviar a revisión e ir al siguiente",
  "admin.wizard.reconcile.save_next": "Guardar e ir al siguiente",
  "admin.wizard.reconcile.skip": "No estoy seguro, omitir",
  "admin.wizard.reconcile.not_a_duplicate": "No es un duplicado, ir al siguiente",
  "admin.wizard.reconcile.full_form": "Abrir el formulario completo",
  "admin.wizard.reconcile.records_with_no_date": "Registros sin fecha",
  "admin.wizard.reconcile.records_with_no_rights_statement":
    "Registros sin declaración de derechos",
  "admin.wizard.reconcile.records_with_no_place": "Registros sin lugar",
  "admin.wizard.reconcile.drafts_nobody_has_sent_for_review":
    "Borradores que nadie ha enviado a revisión",
  "admin.wizard.reconcile.records_that_may_be_duplicates": "Registros que podrían estar duplicados",
  "admin.wizard.reconcile.names_typed_as_plain_text_a":
    "Nombres escritos como texto simple (un creador, por ejemplo)",
  "admin.wizard.reconcile.every_record_of_this_site": "Todos los registros de este sitio",
  "admin.wizard.reconcile.one_of_my_saved_sets": "Uno de mis conjuntos guardados",
  "admin.wizard.reconcile.one_collection_and_everything_filed_in":
    "Una colección y todo lo archivado en ella",
  "admin.wizard.reconcile.what_is_the_field": "¿Cuál es el campo {field}?",
  "admin.wizard.reconcile.what_can_people_do_with_this":
    "¿Qué puede hacer la gente con esto? (derechos)",
  "admin.wizard.reconcile.answer_the_question_first_or_choose":
    "Responda primero la pregunta o elija No estoy seguro, omitir.",
  "admin.wizard.reconcile.someone_changed_this_record_since_you":
    "Alguien cambió este registro después de que usted lo abrió. Omítalo o abra el formulario completo.",
  "admin.wizard.movement.no_rights": "Su rol en este sitio no incluye registrar esto.",
  "admin.wizard.movement.chosen": "Elegido:",
  "admin.wizard.movement.new_person": "Aún no está en el catálogo: agréguelo primero",
  "admin.wizard.movement.thing": "Qué es (línea {n})",
  "admin.wizard.movement.how_many": "Cuántos (línea {n})",
  "admin.wizard.movement.condition": "Su estado de conservación (línea {n})",
  "admin.wizard.movement.condition_help":
    "Rayones, piezas sueltas, cualquier cosa que vigilar. Déjelo vacío si no lo ha revisado.",
  "admin.wizard.movement.remove_line": "Quitar la línea {n}",
  "admin.wizard.movement.add_line": "Agregar otra línea",
  "admin.wizard.movement.find_item": "Buscar un objeto catalogado para agregar",
  "admin.wizard.movement.check_none":
    "Todavía no hay nada catalogado en la lista, así que no se registra ninguna revisión en un objeto: anote el estado de conservación en cada línea o indique que no está seguro.",
  "admin.wizard.movement.check_count":
    "{count, plural, one {La revisión se registra en # objeto catalogado.} other {La revisión se registra en cada uno de los # objetos catalogados.}}",
  "admin.wizard.movement.check_found": "Estado de conservación observado",
  "admin.wizard.movement.check_by": "Revisado por",
  "admin.wizard.movement.check_note": "Lo que se observó (opcional)",
  "admin.wizard.movement.print_receipt": "Imprimir el recibo",
  "admin.wizard.entry.title": "Entrada de objetos",
  "admin.wizard.entry.lead":
    "Algo llegó antes de ingresarse, o quizá nunca se ingrese: de quién es, por qué, cuándo, qué es y cómo se veía. Se guarda como una recepción abierta, con un recibo para el propietario en su página.",
  "admin.wizard.entry.find_owner": "Buscar al propietario en el catálogo",
  "admin.wizard.entry.reason": "¿Por qué llegó?",
  "admin.wizard.entry.arrived": "Llegó el",
  "admin.wizard.entry.how": "¿Cómo llegó?",
  "admin.wizard.entry.due_back": "Se devuelve a más tardar el (si va a devolverse)",
  "admin.wizard.entry.accepted": "El propietario aceptó el recibo el",
  "admin.wizard.entry.said": "Lo que dijo el propietario al respecto",
  "admin.wizard.entry.number": "Número de entrada",
  "admin.wizard.exit.title": "Salida de objetos",
  "admin.wizard.exit.lead":
    "Algo sale, de forma definitiva o por un tiempo: por qué, quién se lo lleva, qué, cuándo y quién lo permitió. Se guarda como salida planificada; márquela como hecha en su página cuando los objetos hayan salido.",
  "admin.wizard.exit.reason": "¿Por qué sale?",
  "admin.wizard.exit.find_recipient": "Buscar en el catálogo a quien se lo lleva",
  "admin.wizard.exit.leaves": "Sale el",
  "admin.wizard.exit.due_back": "Debe regresar el",
  "admin.wizard.exit.authorised_by": "Autorizado por",
  "admin.wizard.exit.authorised_on": "Autorizado el",
  "admin.wizard.exit.notes": "Embalaje y notas",
  "admin.wizard.exit.number": "Número de salida",
  "admin.wizard.move.title": "Mover objetos",
  "admin.wizard.move.lead":
    "Escanee o elija lo que se mueve y a dónde va, indique por qué y confirme. El traslado de cada objeto queda anotado, y una caja lleva consigo todo lo que contiene.",
  "admin.wizard.loan_move.send_title": "Enviar un préstamo",
  "admin.wizard.loan_move.send_lead":
    "Registra la salida de los objetos de un préstamo: su estado de conservación, a dónde van y cuándo.",
  "admin.wizard.loan_move.send_save": "Registrar la salida de los objetos",
  "admin.wizard.loan_move.receive_title": "Recibir objetos prestados",
  "admin.wizard.loan_move.receive_lead":
    "Registra la llegada de los objetos de un préstamo: su estado de conservación, dónde los colocó y una recepción con recibo para el prestador.",
  "admin.wizard.loan_move.receive_save": "Registrar la llegada",
  "admin.wizard.loan_move.no_intake":
    "Los objetos quedaron registrados como presentes, pero no se hizo ninguna recepción. {why}",
  "admin.wizard.loan_move.entry_receipt": "Imprimir el recibo de la entrada {number}",
  "admin.wizard.loan_move.intakes_open":
    "Los objetos se devolvieron, pero estas recepciones no se pudieron marcar como devueltas: {numbers}.",
  "admin.wizard.loan_move.return_title": "Devolver un préstamo",
  "admin.wizard.loan_move.return_lead":
    "Registra la devolución de los objetos de un préstamo, con el estado de conservación de cada uno junto al observado antes.",
  "admin.wizard.loan_move.return_save": "Registrar la devolución de los objetos",
  "admin.wizard.loan_move.no_rights":
    "No puede ver los préstamos: necesita ver registros en un sitio.",
  "admin.wizard.loan_move.chosen": "Elegido: préstamo",
  "admin.wizard.loan_move.choose": "Elegir {number}",
  "admin.wizard.loan_move.due": "vence el {day}",
  "admin.wizard.loan_move.before": "Antes: {condition}, revisado por {name} el {day}",
  "admin.wizard.loan_move.loans_aria": "Préstamos con objetos por mover",
  "admin.wizard.loan_move.none_to_move":
    "Ningún préstamo acordado que usted pueda cambiar tiene un objeto que mover de esta forma.",
  "admin.wizard.loan_move.waiting_agreement": "Aún sin acordar, así que nada puede salir:",
  "admin.wizard.loan_move.items_legend": "Objetos que se mueven ahora",
  "admin.wizard.loan_move.no_check_before":
    "No se hizo ninguna revisión de estado de conservación antes.",
  "admin.wizard.loan_move.condition_of": "Estado de conservación de {name}",
  "admin.wizard.loan_move.found_on": "Lo que encontró en {name}",
  "admin.wizard.loan_move.worse":
    "Está peor que antes. Indique qué cambió y avise a la otra parte antes de que alguien firme.",
  "admin.wizard.loan_move.checked_by": "Revisado por",
  "admin.wizard.loan_move.checked_by_help":
    "Las revisiones se registran solo cuando usted indica quién las hizo.",
  "admin.wizard.loan_move.going_to": "Va a",
  "admin.wizard.loan_move.find_place": "Buscar el lugar (una sala, un estante o una caja)",
  "admin.wizard.loan_move.no_places": "Ningún lugar tiene ese nombre.",
  "admin.wizard.loan_move.places": "Lugares",
  "admin.wizard.loan_move.new_place": "Otro lugar en {name}",
  "admin.wizard.loan_move.new_place_help":
    "Póngale nombre si no aparece arriba, como la galería o la dirección. Se agrega a Depósito como un lugar externo.",
  "admin.wizard.loan_move.day": "Día",
  "admin.wizard.loan_move.how": "Cómo viaja",
  "admin.wizard.loan_move.some_refused": "Algunos objetos no se movieron:",
  "admin.wizard.loan_move.refused_list": "Objetos no movidos",
  "admin.wizard.loan_move.checks_failed":
    "Estos objetos se movieron, pero no se guardó su revisión de estado de conservación: {names}. Regístrela en cada objeto.",
  "admin.wizard.loan_move.all_back":
    "Todo lo de este préstamo ha regresado. Abra el préstamo para cerrarlo.",
  "wizard.add_borrow.value_of": "Valor de {name}",
  "wizard.add_borrow.total": "Valor de todo el préstamo",
  "wizard.add_borrow.total_help":
    "Déjelo vacío para sumar los valores de los objetos. Solo números, como 2500.00.",
  "wizard.add_borrow.policy": "¿Qué póliza lo cubre?",
  "wizard.add_borrow.policy_insurer": "Aseguradora",
  "wizard.add_borrow.policy_number": "Número de póliza",
  "wizard.add_borrow.policy_help":
    "Con una aseguradora, un número y sus fechas, la póliza se agrega a Seguro e indica este préstamo.",
  "wizard.add_borrow.policy_begins": "La póliza comienza",
  "wizard.add_borrow.policy_ends": "La póliza termina",
  "wizard.add_borrow.policy_no_rights":
    "Indicar la póliza requiere el permiso de Finanzas. Guarde el préstamo y luego pida a alguien con Finanzas que la agregue en Seguro.",
  "wizard.add_borrow.policy_gone": "Esa póliza ya no existe.",
  "wizard.add_borrow.policy_left": "La póliza no se guardó con este préstamo. {why}",
  "wizard.add_borrow.values_left":
    "Los valores de algunos objetos no se guardaron como valoraciones. {why} Pueden agregarse en cada objeto.",
  "admin.wizard.move.no_rights": "No puede ver el depósito: necesita ver registros en un sitio.",
  "admin.wizard.move.scan_form": "Escanee o escriba lo que se mueve",
  "admin.wizard.move.scan_what": "Código de barras de una caja o número de un objeto",
  "admin.wizard.move.add_code": "Agregarlo",
  "admin.wizard.move.choices": "Más de un objeto coincide: elija uno",
  "admin.wizard.move.nothing_found": "Nada tiene el código de barras o número «{code}».",
  "admin.wizard.move.find_item": "O busque un objeto en el catálogo",
  "admin.wizard.move.moving": "Se mueve:",
  "admin.wizard.move.box_line": "{name} (una caja, con todo lo que contiene)",
  "admin.wizard.move.remove": "Quitar {name}",
  "admin.wizard.move.going_to": "Va a:",
  "admin.wizard.move.scan_where_form": "Escanee o escriba a dónde va",
  "admin.wizard.move.scan_where": "Código de barras de la caja, estante o sala a donde va",
  "admin.wizard.move.use_code": "Usar este lugar",
  "admin.wizard.move.no_such_place":
    "Ningún lugar de almacenamiento tiene el código de barras «{code}».",
  "admin.wizard.move.find_place": "O busque el lugar por nombre",
  "admin.wizard.move.no_places": "Ningún lugar de almacenamiento tiene ese nombre.",
  "admin.wizard.move.places": "Lugares de almacenamiento",
  "admin.wizard.move.into_itself":
    "Una caja no puede ir dentro de sí misma: {names}. Elija otro lugar.",
  "admin.wizard.move.box_into_itself": "Una caja no puede ir dentro de sí misma.",
  "admin.wizard.move.box_gone": "Esa caja ya no está en el almacenamiento.",
  "admin.wizard.move.reason": "¿Por qué se mueve?",
  "admin.wizard.move.back_by": "Regresa a más tardar el (opcional)",
  "admin.wizard.move.moved_on": "Se movió el",
  "admin.wizard.move.position": "Carpeta, cajón o ranura",
  "admin.wizard.move.note": "Nota sobre el traslado",
  "admin.wizard.move.nothing_to_move": "Primero indique qué se mueve y a dónde va.",
  "admin.wizard.move.some_refused":
    "Estos no se movieron. No hace falta nada más con los que sí: mueva estos por separado una vez resuelto el problema.",
  "admin.wizard.move.refused_list": "No movidos",
  "admin.accessions.catalog_picker.open": "Abrir {title} en una pestaña nueva",
  "admin.accessions.catalog_picker.type_a_name_or_title_to":
    "Escriba un nombre o título que buscar.",
  "admin.accessions.catalog_picker.searching": "Buscando…",
  "admin.accessions.catalog_picker.nothing_found_for_value": "No se encontró nada para «{value}».",
  "admin.accessions.catalog_picker.shown_number_found_for_value":
    "Resultados para «{value}»: {shown, number}.",
  "admin.accessions.catalog_picker.the_search_didn_t_work_problem":
    "La búsqueda no funcionó. {problem}",
  "admin.accessions.catalog_picker.results_props": "Resultados: {props}",
  "admin.accessions.catalog_picker.chose_title": "Se eligió «{title}».",
  "admin.accessions.model.gift": "Donación",
  "admin.accessions.model.purchase": "Compra",
  "admin.accessions.model.bequest": "Legado",
  "admin.accessions.model.transfer": "Transferencia",
  "admin.accessions.model.field_collection": "Recolección de campo",
  "admin.accessions.model.found_in_the_collection": "Encontrado en la colección",
  "admin.accessions.model.other": "Otro",
  "admin.accessions.model.deed_missing": "Falta la escritura",
  "admin.accessions.model.sent_for_signature": "Enviada para firma",
  "admin.accessions.model.signed": "Firmada",
  "admin.accessions.model.not_needed": "No se necesita",
  "admin.accessions.mark_deed.someone_else_saved_this_accession_since":
    "Otra persona guardó este ingreso después de que se leyó la lista. Vuelva a cargar la lista e intente de nuevo.",
  "admin.accessions.mark_deed.this_accession_no_longer_exists_or":
    "Este ingreso ya no existe o usted no puede verlo.",
  "admin.accessions.mark_deed.you_can_t_change_this_accession":
    "No puede cambiar este ingreso: se necesita el rol de relaciones con donantes en sus sitios.",
  "admin.accessions.mark_deed.not_saved_problem": "No se guardó. {problem}",
  "admin.accessions.mark_deed.mark_number_as_sent": "Marcar {number} como enviado",
  "admin.accessions.mark_deed.mark_number_as_signed": "Marcar {number} como firmado",
  "admin.accessions.printout_data.accession": "Ingreso",
  "admin.accessions.printout_data.received": "Recibido",
  "admin.accessions.printout_data.donor_or_source": "Donante o fuente",
  "admin.accessions.printout_data.method": "Método",
  "admin.accessions.printout_data.materials": "Materiales",
  "admin.accessions.printout_data.deed_of_gift": "Escritura de donación",
  "admin.accessions.printout_data.records": "Registros",
  "admin.accessions.printout_data.the_materials": "los materiales",
  "admin.accessions.printout_data.on_behalf_of_organization_name_thank":
    "En nombre de {organizationName}, gracias por su generosa donación de {what}",
  "admin.accessions.printout_data.on_behalf_of_organization_name_thank_2":
    "En nombre de {organizationName}, gracias por su participación en el legado de {what}",
  "admin.accessions.printout_data.on_behalf_of_organization_name_thank_3":
    "En nombre de {organizationName}, gracias por confiarnos {what}",
  "admin.accessions.printout_data.received_on_received_text": "recibido el {receivedText}",
  "admin.accessions.printout_data.dear_source_agent": "Estimado/a {sourceAgent}:",
  "admin.accessions.printout_data.it_is_now_part_of_our":
    "Ahora forma parte de nuestra colección con el número de ingreso {number}.",
  "admin.accessions.printout_data.gifts_like_yours_keep_this_history":
    "Las donaciones como la suya mantienen a salvo esta historia para quienes vengan después.",
  "admin.accessions.printout_data.we_are_grateful_for_your_trust":
    "Agradecemos su confianza y su generosidad.",
  "admin.accessions.printout_data.with_thanks": "Con agradecimiento,",
  "admin.sheet_wizard.offer": "Mejor ir paso a paso",
  "admin.sheet_wizard.handed_over":
    "Traído de la importación paso a paso, con {name}. Revíselo de nuevo antes de guardar.",
  "admin.sheet_wizard.handed_over_no_file":
    "Traído de la importación paso a paso. Elija la hoja de cálculo para continuar.",
  "admin.sheet_wizard.lead":
    "Una pregunta a la vez, de una hoja de cálculo a registros. Nada se guarda hasta que usted lo indique al final.",
  "admin.sheet_wizard.unnamed": "Una hoja de cálculo",
  "admin.sheet_wizard.save": "Importarlos",
  "admin.sheet_wizard.step.mode": "¿Son registros nuevos o cambios a registros que ya están aquí?",
  "admin.sheet_wizard.why.mode":
    "Los registros nuevos se crean como borradores y nunca tocan uno que ya está aquí. Los cambios localizan cada registro por su número de ID, y usted ve cada cambio antes de que se guarde.",
  "admin.sheet_wizard.step.template": "¿Qué plantilla los describe?",
  "admin.sheet_wizard.why.template":
    "La plantilla determina qué campos pueden llenar las columnas.",
  "admin.sheet_wizard.step.kind": "¿Qué es cada fila?",
  "admin.sheet_wizard.why.kind":
    "Todas las filas de una hoja de cálculo son el mismo tipo de registro.",
  "admin.sheet_wizard.step.level": "¿En qué nivel están?",
  "admin.sheet_wizard.why.level":
    "Una unidad archivística es una colección completa, una parte de ella, una carpeta o un solo objeto.",
  "admin.sheet_wizard.step.file": "¿Qué hoja de cálculo?",
  "admin.sheet_wizard.why.file":
    "Una fila por cada registro, con encabezados en la primera fila. Solo se lee la primera hoja de un libro de Excel y las fórmulas nunca se ejecutan.",
  "admin.sheet_wizard.step.columns": "¿Qué contiene cada columna?",
  "admin.sheet_wizard.why.columns":
    "Las columnas cuyo encabezado nombra un campo ya están asignadas. Asigne las demás o déjelas omitidas.",
  "admin.sheet_wizard.step.boxes": "¿Dónde están las cajas?",
  "admin.sheet_wizard.why.boxes":
    "Una columna nombra cajas o carpetas. Las cajas que aún no están en el almacenamiento se crean en este lugar.",
  "admin.sheet_wizard.step.names": "¿A quién y qué se refieren estos nombres?",
  "admin.sheet_wizard.why.names":
    "Asociar un nombre con el registro o término que ya tiene mantiene junto todo lo relacionado.",
  "admin.sheet_wizard.step.preview": "¿Se ven bien los primeros registros?",
  "admin.sheet_wizard.why.preview":
    "Así se verán. Si algo está en el lugar equivocado, regrese y cambie su columna.",
  "admin.sheet_wizard.step.check": "¿Está lista la hoja de cálculo?",
  "admin.sheet_wizard.why.check":
    "Cada fila se revisó como si se hubiera escrito a mano. Una fila con un problema no se importa hasta que se corrija.",
  "admin.sheet_wizard.step.changes": "¿Son estos los cambios correctos?",
  "admin.sheet_wizard.why.changes":
    "Desmarque cualquier registro que quiera dejar como está. Una celda vacía no cambia nada, y puede deshacer la importación después.",
  "admin.sheet_wizard.file_first": "Elija primero la hoja de cálculo.",
  "admin.sheet_wizard.earlier_first":
    "Responda primero las preguntas anteriores: si los registros son nuevos y qué plantilla los describe.",
  "admin.sheet_wizard.choose_again":
    "La hoja de cálculo no se conserva con una importación sin terminar. Elija {name} de nuevo para continuar: sus demás respuestas siguen aquí.",
  "admin.sheet_wizard.using": "Usando {name}.",
  "admin.sheet_wizard.another_file": "Elegir otro archivo",
  "admin.sheet_wizard.corrected_file": "¿Ya la corrigió? Elija la hoja de cálculo corregida",
  "admin.sheet_wizard.reading": "Leyendo la hoja de cálculo…",
  "admin.sheet_wizard.rows_read":
    "{count, plural, one {# fila por importar.} other {# filas por importar.}}",
  "admin.sheet_wizard.title_needed":
    "Indique qué columna contiene el título: todo registro nuevo necesita uno.",
  "admin.sheet_wizard.number_needed":
    "Indique qué columna contiene el número de ID: localiza el registro que cambia cada fila.",
  "admin.sheet_wizard.samples": "Contiene: {samples}",
  "admin.sheet_wizard.column_empty": "Esta columna está vacía.",
  "admin.sheet_wizard.guess": "Esto parece ser {label}.",
  "admin.sheet_wizard.guess_use": "Usarlo",
  "admin.sheet_wizard.guess_use_named": "Usarlo: {label} para {heading}",
  "admin.sheet_wizard.columns_used": "{filled, number} de {total, number} columnas usadas",
  "admin.sheet_wizard.checking": "Revisando cada fila…",
  "admin.sheet_wizard.check_again": "Revisar de nuevo",
  "admin.sheet_wizard.preview_none":
    "Ninguna fila puede convertirse todavía en un registro. El siguiente paso explica por qué.",
  "admin.sheet_wizard.preview_count":
    "Los primeros {shown, number} de {total, number} registros nuevos.",
  "admin.sheet_wizard.preview_files": "Archivos",
  "admin.sheet_wizard.preview_position": "Posición en un mapa",
  "admin.sheet_wizard.no_problems": "No se encontraron problemas.",
  "admin.sheet_wizard.too_many":
    "Una importación crea como máximo {most, number} registros. Divida la hoja de cálculo en otras más pequeñas e importe cada una.",
  "admin.sheet_wizard.place_needed":
    "Primero indique dónde están las cajas: regrese a esa pregunta.",
  "admin.sheet_wizard.problems": "Qué corregir en la hoja de cálculo",
  "admin.sheet_wizard.more_problems":
    "{count, plural, one {Y # problema más.} other {Y # problemas más.}}",
  "admin.sheet_wizard.rows": "Filas {rows}",
  "admin.sheet_wizard.rows_more": "Filas {rows} y {more, number} más",
  "admin.sheet_wizard.where": "{rows}, columna «{column}»",
  "admin.sheet_wizard.skip_refused":
    "{refused, plural, one {Dejar fuera la fila con un problema} other {Dejar fuera las # filas con problemas}} e importar las otras {create, number}",
  "admin.sheet_wizard.fix.title": "Escriba un título en esta fila o elimine la fila.",
  "admin.sheet_wizard.fix.number": "Corrija el número de ID en esta fila.",
  "admin.sheet_wizard.fix.files": "Corrija los nombres de archivo, separados por |.",
  "admin.sheet_wizard.fix.position":
    "Escriba la latitud y la longitud como números, como 29.46 y -95.05.",
  "admin.sheet_wizard.fix.box": "Corrija la caja o carpeta, u omita esa columna.",
  "admin.sheet_wizard.fix.no_column": "Agregue una columna para {label} o asigne una a ese campo.",
  "admin.sheet_wizard.fix.list": "Use uno de: {choices}.",
  "admin.sheet_wizard.fix.date":
    "Escriba las fechas como 1923, 1923-05 o 1923-05-14, y un año aproximado como 1923~.",
  "admin.sheet_wizard.fix.name":
    "Regrese a la pregunta de los nombres e indique qué significa, o corrija la celda.",
  "admin.sheet_wizard.fix.cell": "Corrija la celda.",
  "admin.sheet_wizard.check_done":
    "{create, plural, one {# borrador nuevo} other {# borradores nuevos}}{refused, plural, =0 {} one {, dejando fuera # fila} other {, dejando fuera # filas}}",
  "admin.sheet_wizard.changes_done":
    "{count, plural, one {Cambios a # registro} other {Cambios a # registros}}",
  "admin.sheet_wizard.new_records":
    "{count, plural, one {# borrador nuevo} other {# borradores nuevos}}",
  "admin.sheet_wizard.changed_records":
    "{count, plural, one {cambios a # registro} other {cambios a # registros}}",
  "admin.sheet_wizard.none_saved": "No se guardó nada. {problem}",
  "admin.sheet_wizard.look_again":
    "Algo cambió desde la revisión. Vea la revisión de nuevo con Editar y luego importe.",
  "admin.sheet_wizard.stopped":
    "La importación se detuvo a la mitad. {problem} Lo que se guardó aparece aquí y puede deshacerse; importe la hoja de cálculo de nuevo para el resto.",
  "admin.sheet_wizard.see_records": "Ver los registros",
  "admin.sheet_wizard.names.answer":
    "{total, plural, one {# nombre} other {# nombres}}, {open, plural, =0 {todos resueltos} one {# aún por asociar} other {# aún por asociar}}",
  "admin.sheet_wizard.names.open_note":
    "Las filas con un nombre aún por asociar no se pueden importar.",
  "admin.sheet_wizard.names.cut":
    "Esta hoja de cálculo tiene más nombres de los que se asocian a la vez. Divídala en otras más pequeñas para asociarlos todos.",
  "admin.sheet_wizard.names.looking": "Buscando los nombres…",
  "admin.sheet_wizard.names.look_again": "Buscar los nombres de nuevo",
  "admin.sheet_wizard.names.add_person":
    "Agregar una persona u organización que no está en el catálogo (se abre en una pestaña nueva)",
  "admin.sheet_wizard.names.matched":
    "{count, plural, one {# nombre asociado} other {# nombres asociados}}",
  "admin.sheet_wizard.names.means": "significa {label}.",
  "admin.sheet_wizard.names.left_out": "dejado fuera de los registros.",
  "admin.sheet_wizard.names.new.controlled_term":
    "aún no se usa aquí, así que pasa a ser un término propio.",
  "admin.sheet_wizard.names.new.place":
    "no es un registro de lugar, así que solo se conserva su nombre.",
  "admin.sheet_wizard.names.none.controlled_term":
    "no es un término usado aquí, y este campo necesita uno de su lista.",
  "admin.sheet_wizard.names.none.record_link": "ningún registro aquí tiene este nombre.",
  "admin.sheet_wizard.names.several.record_link": "más de un registro tiene este nombre.",
  "admin.sheet_wizard.names.use": "Usar «{label}»",
  "admin.sheet_wizard.names.use_for": "Usar «{label}» para {name}",
  "admin.sheet_wizard.names.find": "Buscar el registro",
  "admin.sheet_wizard.names.find_named": "Buscar el registro: {name}",
  "admin.sheet_wizard.names.find_term": "Buscar un término",
  "admin.sheet_wizard.names.find_term_named": "Buscar un término: {name}",
  "admin.sheet_wizard.names.search": "Buscar el registro al que se refiere «{name}»",
  "admin.sheet_wizard.names.verb": "Elegir",
  "admin.sheet_wizard.names.leave_out": "Dejarlo fuera",
  "admin.sheet_wizard.names.leave_out_named": "Dejarlo fuera: {name}",
  "admin.sheet_wizard.names.take_back": "Cambiar",
  "admin.sheet_wizard.names.take_back_named": "Cambiar: {name}",
  "admin.wizard.deaccession.title": "Dar de baja un objeto",
  "admin.wizard.deaccession.lead":
    "Retire objetos de la colección como esperan las normas museísticas: qué, por qué, el donante, la aprobación, cómo sale y cuándo se completa. Nada se elimina y se conserva cada paso.",
  "admin.wizard.deaccession.chosen": "Salen de la colección",
  "admin.wizard.deaccession.find": "Buscar un objeto en el catálogo",
  "admin.wizard.deaccession.reason": "¿Por qué sale?",
  "admin.wizard.deaccession.case": "La justificación",
  "admin.wizard.deaccession.notice": "¿Debe avisarse al donante?",
  "admin.wizard.deaccession.notified_on": "Avisado el",
  "admin.wizard.deaccession.approved": "¿Se ha aprobado?",
  "admin.wizard.deaccession.decided_on": "El día en que decidió la junta",
  "admin.wizard.deaccession.minute": "Acta o resolución",
  "admin.wizard.deaccession.minute_help":
    "Dónde está anotada la decisión, como «Actas 2026-11, punto 4».",
  "admin.wizard.deaccession.reviewed":
    "He leído las restricciones de la escritura de donación de estos objetos (o no hay ninguna)",
  "admin.wizard.deaccession.disposal_later":
    "Esto se conserva con las respuestas y se registra en su página cuando alguien lo aprueba; el asistente lo registra ahora solo con la decisión de la junta.",
  "admin.wizard.deaccession.method": "¿Cómo saldrá?",
  "admin.wizard.deaccession.recipient": "Quién lo recibe",
  "admin.wizard.deaccession.disposed_on": "El día en que salió",
  "admin.wizard.deaccession.disposal_note": "Nota sobre la disposición final",
  "admin.wizard.deaccession.finished": "¿Está terminado?",
  "admin.wizard.deaccession.number": "Número de baja",
  "admin.wizard.deaccession.check_loan":
    "{title} está en un préstamo acordado: cierre primero el préstamo.",
  "admin.wizard.deaccession.check_exhibition":
    "{title} está en una exposición planificada o instalada: quítelo primero.",
  "admin.wizard.deaccession.check_deed":
    "La escritura de donación de {title} tiene restricciones: alguien que pueda leer escrituras debe leerlas antes de aprobar.",
  "admin.wizard.deaccession.check_published":
    "{title} está publicado: retírelo de los sitios públicos antes de completar.",
  "admin.wizard.deaccession.check_parts":
    "Hay registros archivados bajo estos, o escaneos de ellos, publicados o en espera de revisión: indíquelos, retírelos o muévalos primero.",
  "admin.wizard.deaccession.checks": "Lo que revisarán la aprobación y la finalización",
  "admin.wizard.deaccession.checks_found": "Antes de poder avanzar:",
  "admin.wizard.deaccession.checks_clear":
    "Nada lo impide: no hay préstamo acordado, exposición abierta, restricción de escritura ni registro publicado.",
  "admin.wizard.deaccession.step_refused":
    "Se guardó, pero no se dio el siguiente paso: {problem} Termínelo en su página.",
  "admin.wizard.deaccession.done_approved": "La aprobación de la junta quedó registrada.",
  "admin.wizard.deaccession.done_disposal": "La disposición final quedó registrada.",
  "admin.wizard.deaccession.done_completed": "Quedó completada.",
  "admin.wizard.model.dates_let_people_find_it_by":
    "Las fechas permiten encontrarlo por época, y una fecha aproximada en palabras es mejor que ninguna.",
  "admin.wizard.model.a_few_sentences_here_are_what":
    "Unas pocas oraciones aquí son lo que la mayoría de las personas lee primero.",
  "admin.wizard.model.linking_to_the_record_of_a":
    "Vincularlo al registro de una persona, lugar o cosa mantiene juntas todas sus menciones.",
  "admin.wizard.model.a_term_from_a_shared_list":
    "Un término de una lista compartida permite encontrar todo sobre la misma materia.",
  "admin.wizard.model.it_helps_others_find_and_understand":
    "Ayuda a otros a encontrar y entender el registro.",
  "admin.wizard.drafts.untitled": "Sin título",
  "admin.wizard.registry.import_a_spreadsheet": "Importar una hoja de cálculo",
  "admin.wizard.registry.add_a_person": "Agregar una persona",
  "admin.wizard.registry.catalog_an_item": "Catalogar un objeto",
  "admin.wizard.registry.lend_an_item": "Prestar un objeto",
  "admin.wizard.registry.send_out_a_loan": "Enviar un préstamo",
  "admin.wizard.registry.return_a_loan": "Devolver un préstamo",
  "admin.wizard.registry.borrow_an_item": "Tomar prestado un objeto",
  "admin.wizard.registry.receive_borrowed_items": "Recibir objetos prestados",
  "admin.wizard.registry.file_records_that_need_sorting": "Ordenar registros que lo necesitan",
  "admin.wizard.registry.object_entry": "Entrada de objetos",
  "admin.wizard.registry.object_exit": "Salida de objetos",
  "admin.wizard.registry.move_objects": "Mover objetos",
  "admin.wizard.registry.deaccession_an_item": "Dar de baja un objeto",
  "admin.wizard.registry.log_a_donation": "Registrar una donación",
  "admin.wizard.registry.get_a_deed_of_gift_signed":
    "Obtener la firma de una escritura de donación",
  "admin.wizard.registry.make_a_deed_of_gift_form": "Crear un formulario de escritura de donación",
  "admin.wizard.registry.add_a_team_member": "Agregar un miembro al equipo",
  "admin.wizard.item_files.untitled_file": "Archivo sin título",
  "admin.wizard.add_item.what_the_item_shows_and_when":
    "Lo que muestra el objeto y cuándo ayudan a encontrarlo. Expresiones como «hacia 1920» son válidas.",
  "admin.wizard.add_item.linking_to_the_person_or_organization":
    "Vincularlo a la persona u organización mantiene juntas todas sus menciones.",
  "admin.wizard.add_item.where_it_came_from_is_the":
    "De dónde vino es el comienzo de su historia y lo que se le prometió a un donante.",
  "admin.wizard.add_item.a_box_and_shelf_are_how":
    "Una caja y un estante son la forma en que la siguiente persona lo vuelve a encontrar.",
  "admin.wizard.add_item.rights_decide_who_may_see_it":
    "Los derechos determinan quién puede verlo y usarlo, y si puede publicarse.",
  "admin.wizard.add_item.what_is_it": "¿Qué es?",
  "admin.wizard.add_item.it_decides_which_questions_are_asked":
    "Determina qué preguntas se hacen y cómo se lista el objeto.",
  "admin.wizard.add_item.what_is_it_called": "¿Cómo se llama?",
  "admin.wizard.add_item.a_short_title_in_your_own":
    "Un título breve con sus propias palabras; puede mejorarlo después. Es público una vez publicado el registro.",
  "admin.wizard.add_item.a_new_item": "Un objeto nuevo",
  "admin.wizard.add_item.save_and_catalog_another": "Guardar y catalogar otro",
  "admin.wizard.add_loan.good": "Bueno",
  "admin.wizard.add_loan.fair": "Regular",
  "admin.wizard.add_loan.needs_conservation_not_fit_to_travel":
    "Necesita conservación (no apto para viajar)",
  "admin.wizard.add_loan.who_is_borrowing_it": "¿Quién lo toma prestado?",
  "admin.wizard.add_loan.the_borrower_is_a_person_or":
    "El prestatario es una persona u organización que ya está en el catálogo; si no lo está, agréguela primero con Agregar una persona.",
  "admin.wizard.add_loan.why_is_it_being_borrowed": "¿Por qué se pide prestado?",
  "admin.wizard.add_loan.an_exhibit_research_or_a_photograph":
    "Una exhibición, investigación o una fotografía: figura en el acuerdo de préstamo y en el historial del registro.",
  "admin.wizard.add_loan.from_when_until_when": "¿Desde cuándo y hasta cuándo?",
  "admin.wizard.add_loan.the_loan_is_overdue_when_the":
    "El préstamo está vencido cuando pasa la fecha final y algún objeto no ha regresado.",
  "admin.wizard.add_loan.which_items_are_going": "¿Qué objetos van?",
  "admin.wizard.add_loan.each_item_gets_its_own_return":
    "Cada objeto tiene su propia devolución y revisión de estado de conservación en el préstamo.",
  "admin.wizard.add_loan.what_condition_is_it_in_before":
    "¿En qué estado de conservación está antes de salir?",
  "admin.wizard.add_loan.a_condition_check_made_now_is":
    "La devolución se compara con una revisión de estado de conservación hecha ahora. Se registra en cada objeto que sale.",
  "admin.wizard.add_loan.what_is_it_worth_and_who": "¿Cuánto vale y quién lo asegura?",
  "admin.wizard.add_loan.the_value_is_for_the_insurance":
    "El valor es para el seguro y el acuerdo de préstamo. Nunca se muestra públicamente.",
  "admin.wizard.add_loan.are_there_conditions_of_the_loan": "¿Hay condiciones del préstamo?",
  "admin.wizard.add_loan.handling_display_lighting_or_credit_lines":
    "Manipulación, exhibición, iluminación o líneas de crédito que el prestatario debe respetar.",
  "admin.wizard.add_loan.what_is_the_loan_s_number": "¿Cuál es el número del préstamo?",
  "admin.wizard.add_loan.your_own_reference_like_2026_l":
    "Su propia referencia, como 2026-L-014; no hay dos préstamos concedidos con la misma.",
  "admin.wizard.add_loan.begin_on_to_end_on": "{beginOn} a {endOn}",
  "admin.wizard.add_loan.find_checked_by_checked_by": "{find}, revisado por {checkedBy}",
  "admin.wizard.add_loan.a_new_loan": "Un préstamo nuevo",
  "admin.wizard.add_loan.choose": "Elegir",
  "admin.wizard.add_loan.take_title_off_the_loan": "Quitar {title} del préstamo",
  "admin.wizard.add_loan.add": "Agregar",
  "admin.wizard.add_loan.loan_number": "Préstamo {number}",
  "admin.wizard.add_loan.loan_number_2": "préstamo {number}",
  "admin.wizard.add_loan.a_loan_request_n_condition_checks":
    "una solicitud de préstamo. {failed, plural, one {No se guardó # revisión de estado de conservación} other {No se guardaron # revisiones de estado de conservación}}: {failed, plural, one {regístrela} other {regístrelas}} en el objeto",
  "admin.wizard.add_loan.a_loan_request": "una solicitud de préstamo",
  "admin.wizard.add_loan.save_the_loan_request": "Guardar la solicitud de préstamo",
  "admin.wizard.object_movement.an_enquiry": "Una consulta",
  "admin.wizard.object_movement.to_be_identified": "Por identificar",
  "admin.wizard.object_movement.offered_as_a_gift": "Ofrecido como donación",
  "admin.wizard.object_movement.offered_for_sale": "Ofrecido en venta",
  "admin.wizard.object_movement.a_deposit_for_a_while": "Un depósito por un tiempo",
  "admin.wizard.object_movement.a_loan_in": "Un préstamo recibido",
  "admin.wizard.object_movement.a_commission": "Un encargo",
  "admin.wizard.object_movement.found_in_the_collection": "Encontrado en la colección",
  "admin.wizard.object_movement.something_else": "Otra cosa",
  "admin.wizard.object_movement.brought_in_person": "Entregado en persona",
  "admin.wizard.object_movement.by_post": "Por correo postal",
  "admin.wizard.object_movement.by_courier": "Por mensajería",
  "admin.wizard.object_movement.collected_by_staff": "Recogido por el personal",
  "admin.wizard.object_movement.found": "Encontrado",
  "admin.wizard.object_movement.going_back_to_its_owner": "Devolución a su propietario",
  "admin.wizard.object_movement.transferred_to_another_place_for_good":
    "Transferencia definitiva a otro lugar",
  "admin.wizard.object_movement.disposal": "Disposición final",
  "admin.wizard.object_movement.sold": "Vendido",
  "admin.wizard.object_movement.to_conservation_off_site_it_comes":
    "A conservación, fuera de las instalaciones (regresa)",
  "admin.wizard.object_movement.for_photography_it_comes_back": "Para fotografiarlo (regresa)",
  "admin.wizard.object_movement.for_research_it_comes_back": "Para investigación (regresa)",
  "admin.wizard.object_movement.something_else_it_comes_back": "Otra cosa (regresa)",
  "admin.wizard.object_movement.add": "Agregar",
  "admin.wizard.object_movement.found_checked_by_checked_by_n":
    "{found}, revisado por {checkedBy} ({n, plural, one {# objeto catalogado} other {# objetos catalogados}})",
  "admin.wizard.object_movement.n_condition_checks_weren_t_saved":
    "{failed, plural, one {No se guardó # revisión de estado de conservación} other {No se guardaron # revisiones de estado de conservación}}: {failed, plural, one {regístrela} other {regístrelas}} en el objeto",
  "admin.wizard.object_movement.choose": "Elegir",
  "admin.wizard.object_movement.whose_is_it": "¿De quién es?",
  "admin.wizard.object_movement.the_owner_gets_the_receipt_and":
    "El propietario recibe el recibo y es a quien se le devuelve. Es una persona u organización del catálogo.",
  "admin.wizard.object_movement.spectrum_5_1_object_entry": "Entrada de objetos de Spectrum 5.1",
  "admin.wizard.object_movement.why_has_it_come_in": "¿Por qué llegó?",
  "admin.wizard.object_movement.an_enquiry_a_possible_gift_a":
    "Una consulta, una posible donación, un depósito o un préstamo llevan cada uno a un lugar distinto, y el motivo aparece en el recibo.",
  "admin.wizard.object_movement.when_and_how_did_it_arrive": "¿Cuándo y cómo llegó?",
  "admin.wizard.object_movement.the_day_it_came_starts_its":
    "El día en que llegó inicia su historial aquí. Si va a devolverse, los recordatorios usan la fecha de devolución.",
  "admin.wizard.object_movement.what_came_in": "¿Qué llegó?",
  "admin.wizard.object_movement.a_line_for_each_thing_or":
    "Una línea por cada cosa o grupo, con cómo se veía al llegar: es lo que el propietario acepta en el recibo. Se puede buscar y agregar algo ya catalogado.",
  "admin.wizard.object_movement.was_its_condition_checked_as_it":
    "¿Se revisó su estado de conservación al llegar?",
  "admin.wizard.object_movement.a_condition_check_now_is_what":
    "Las revisiones posteriores se comparan con una revisión hecha ahora. Se registra en cada objeto catalogado; las líneas no catalogadas conservan el estado anotado en ellas.",
  "admin.wizard.object_movement.has_the_owner_accepted_the_receipt":
    "¿El propietario aceptó el recibo?",
  "admin.wizard.object_movement.the_day_they_accepted_it_when":
    "El día en que lo aceptó, si ya lo hizo. Déjelo vacío y entréguele el recibo desde la página de la recepción.",
  "admin.wizard.object_movement.anything_the_owner_said_about_it":
    "¿El propietario dijo algo al respecto?",
  "admin.wizard.object_movement.what_they_told_you_about_where":
    "Lo que le contó sobre su procedencia o qué es, conservado con la entrada.",
  "admin.wizard.object_movement.what_is_the_entry_number": "¿Cuál es el número de entrada?",
  "admin.wizard.object_movement.your_own_number_like_2026_e":
    "Su propio número, como 2026-E-3; no hay dos entradas con el mismo.",
  "admin.wizard.object_movement.due_back_return_by": "se devuelve a más tardar el {returnBy}",
  "admin.wizard.object_movement.accepted_receipt_on": "Aceptado el {receiptOn}",
  "admin.wizard.object_movement.a_new_entry": "Una entrada nueva",
  "admin.wizard.object_movement.intake_number": "Recepción {number}",
  "admin.wizard.object_movement.object_entry_number": "Entrada de objetos {number}",
  "admin.wizard.object_movement.entry_number": "entrada {number}",
  "admin.wizard.object_movement.an_intake_its_receipt_is_on":
    "una recepción. Su recibo está en su página, para que el propietario lo acepte{failed}",
  "admin.wizard.object_movement.an_intake": "una recepción",
  "admin.wizard.object_movement.save_the_entry": "Guardar la entrada",
  "admin.wizard.object_movement.why_is_it_leaving": "¿Por qué sale?",
  "admin.wizard.object_movement.for_good_back_to_its_owner":
    "De forma definitiva (devolución al propietario, transferencia, disposición final, venta) o por un tiempo (conservación, fotografía, investigación). El motivo determina qué hay que revisar.",
  "admin.wizard.object_movement.spectrum_5_1_object_exit": "Salida de objetos de Spectrum 5.1",
  "admin.wizard.object_movement.who_is_taking_it": "¿Quién se lo lleva?",
  "admin.wizard.object_movement.the_person_or_organization_that_receives":
    "La persona u organización que lo recibe y firma el recibo. No se necesita para una disposición final.",
  "admin.wizard.object_movement.what_is_leaving": "¿Qué sale?",
  "admin.wizard.object_movement.pick_each_item_from_the_catalog":
    "Elija cada objeto del catálogo para que su ubicación se mueva con él, o describa lo que no está catalogado, con su estado de conservación al salir.",
  "admin.wizard.object_movement.was_its_condition_checked_before_it":
    "¿Se revisó su estado de conservación antes de salir?",
  "admin.wizard.object_movement.a_condition_check_made_now_is":
    "Una revisión hecha ahora es con lo que se compara si regresa, o la constancia de cómo salió. Se registra en cada objeto catalogado.",
  "admin.wizard.object_movement.when_does_it_leave_and_when":
    "¿Cuándo sale y cuándo debe regresar?",
  "admin.wizard.object_movement.the_day_it_is_planned_to":
    "El día previsto para la salida. Para algo que regresa, los recordatorios usan la fecha en que debe regresar.",
  "admin.wizard.object_movement.who_has_authorised_it": "¿Quién lo ha autorizado?",
  "admin.wizard.object_movement.someone_with_the_authority_to_let":
    "Alguien con autoridad para dejarlo ir: el nombre y el día en que dio su aprobación. Debe completarse antes de marcar la salida como hecha.",
  "admin.wizard.object_movement.anything_to_note": "¿Algo que anotar?",
  "admin.wizard.object_movement.how_it_is_being_packed_or":
    "Cómo se embala o transporta, o cualquier cosa que el destinatario deba saber.",
  "admin.wizard.object_movement.what_is_the_exit_number": "¿Cuál es el número de salida?",
  "admin.wizard.object_movement.your_own_number_like_2026_x":
    "Su propio número, como 2026-X-3; no hay dos salidas con el mismo.",
  "admin.wizard.object_movement.on_authorised_on": "el {authorisedOn}",
  "admin.wizard.object_movement.a_new_exit": "Una salida nueva",
  "admin.wizard.object_movement.exit_number": "Salida {number}",
  "admin.wizard.object_movement.object_exit_number": "Salida de objetos {number}",
  "admin.wizard.object_movement.exit_number_2": "salida {number}",
  "admin.wizard.object_movement.a_planned_exit_mark_it_done":
    "una salida planificada. Márquela como hecha en su página cuando los objetos hayan salido{failed}",
  "admin.wizard.object_movement.a_planned_exit": "una salida planificada",
  "admin.wizard.object_movement.save_the_exit": "Guardar la salida",
  "admin.wizard.guided_move.a_new_permanent_home": "Un nuevo lugar permanente",
  "admin.wizard.guided_move.housed_for_the_first_time": "Almacenado por primera vez",
  "admin.wizard.guided_move.back_to_its_usual_place": "De vuelta a su lugar habitual",
  "admin.wizard.guided_move.found_here_correcting_where_it_is":
    "Encontrado aquí: se corrige su ubicación",
  "admin.wizard.guided_move.to_an_exhibition_it_comes_back": "A una exposición (regresa)",
  "admin.wizard.guided_move.to_conservation_it_comes_back": "A conservación (regresa)",
  "admin.wizard.guided_move.to_be_scanned_or_photographed_it":
    "Para escanearlo o fotografiarlo (regresa)",
  "admin.wizard.guided_move.for_research_it_comes_back": "Para investigación (regresa)",
  "admin.wizard.guided_move.something_else_it_comes_back": "Otra cosa (regresa)",
  "admin.wizard.guided_move.what_is_moving": "¿Qué se mueve?",
  "admin.wizard.guided_move.scan_the_barcode_of_each_box":
    "Escanee el código de barras de cada caja o el número de cada objeto, o búsquelos en el catálogo. Una caja se mueve con todo lo que contiene.",
  "admin.wizard.guided_move.spectrum_5_1_location_and_movement":
    "Control de ubicación y movimiento de Spectrum 5.1",
  "admin.wizard.guided_move.where_is_it_going": "¿A dónde va?",
  "admin.wizard.guided_move.scan_the_barcode_of_the_box":
    "Escanee el código de barras de la caja, estante o sala a donde va, o elíjalo entre sus lugares de almacenamiento.",
  "admin.wizard.guided_move.why_is_it_moving": "¿Por qué se mueve?",
  "admin.wizard.guided_move.a_new_home_changes_where_it":
    "Un nuevo lugar permanente cambia dónde se guarda normalmente; una salida a exposición o conservación no, y puede indicar cuándo regresa.",
  "admin.wizard.guided_move.when_does_it_move": "¿Cuándo se mueve?",
  "admin.wizard.guided_move.the_day_it_moved_starts_its":
    "El día en que se movió inicia su estancia en el nuevo lugar. Déjelo como hoy si se mueve ahora.",
  "admin.wizard.guided_move.where_in_the_new_place_does": "¿En qué parte del nuevo lugar queda?",
  "admin.wizard.guided_move.a_folder_a_drawer_or_a":
    "Una carpeta, un cajón o una ranura, para que la siguiente persona lo encuentre sin buscar. No se usa con cajas: su contenido conserva sus lugares.",
  "admin.wizard.guided_move.anything_to_note_about_the_move": "¿Algo que anotar sobre el traslado?",
  "admin.wizard.guided_move.who_moved_it_how_it_was":
    "Quién lo movió, cómo se embaló o por qué, conservado con el traslado de cada objeto.",
  "admin.wizard.guided_move.name_a_box_with_everything_in":
    "{name} (una caja, con todo lo que contiene)",
  "admin.wizard.guided_move.back_by_return_on": "regresa a más tardar el {returnOn}",
  "admin.wizard.guided_move.today": "Hoy",
  "admin.wizard.guided_move.add": "Agregar",
  "admin.wizard.guided_move.a_move": "Un traslado",
  "admin.wizard.guided_move.moving_number_to_to_label": "{moving, number} a {toLabel}",
  "admin.wizard.guided_move.n_things_to_to_label":
    "{n, plural, one {# cosa} other {# cosas}} a {toLabel}",
  "admin.wizard.guided_move.though_refused_number_couldn_t_be":
    "aunque no se pudieron mover {refused, number}",
  "admin.wizard.guided_move.a_move_what": "un traslado{what}",
  "admin.wizard.guided_move.a_move_2": "un traslado",
  "admin.wizard.guided_move.move_them": "Moverlos",
  "admin.wizard.guided_deaccession.no_there_is_no_donor_to":
    "No: no hay donante a quien avisar, o no hace falta",
  "admin.wizard.guided_deaccession.yes_but_they_haven_t_been":
    "Sí, pero todavía no se le ha avisado",
  "admin.wizard.guided_deaccession.yes_and_they_have_been_told": "Sí, y ya se le avisó",
  "admin.wizard.guided_deaccession.not_yet_someone_else_approves_it":
    "Todavía no: otra persona lo aprueba en su página",
  "admin.wizard.guided_deaccession.the_board_or_governing_body_has":
    "La junta (u órgano de gobierno) ya decidió",
  "admin.wizard.guided_deaccession.what_is_leaving_the_collection": "¿Qué sale de la colección?",
  "admin.wizard.guided_deaccession.find_each_catalogued_item_nothing_is":
    "Busque cada objeto catalogado. Nada se elimina: cada registro permanece, marcado como dado de baja, con todo el expediente conservado.",
  "admin.wizard.guided_deaccession.spectrum_5_1_deaccessioning_and_disposal":
    "Baja y disposición final según Spectrum 5.1",
  "admin.wizard.guided_deaccession.why_is_it_leaving": "¿Por qué sale?",
  "admin.wizard.guided_deaccession.the_reason_and_a_few_sentences":
    "El motivo y unas pocas oraciones que lo justifiquen son lo que lee la persona o junta que lo aprueba.",
  "admin.wizard.guided_deaccession.should_the_donor_be_told": "¿Debe avisarse al donante?",
  "admin.wizard.guided_deaccession.many_deeds_and_donors_expect_to":
    "Muchas escrituras y donantes esperan recibir aviso antes de que salga una donación. Debe hacerse, o no ser necesario, antes de completar la baja.",
  "admin.wizard.guided_deaccession.has_it_been_approved": "¿Se ha aprobado?",
  "admin.wizard.guided_deaccession.someone_other_than_you_approves_it":
    "Otra persona distinta de usted lo aprueba en su página; o, si la junta ya decidió, registre aquí su decisión con la fecha y el acta de la reunión.",
  "admin.wizard.guided_deaccession.how_will_it_leave": "¿Cómo saldrá?",
  "admin.wizard.guided_deaccession.transfer_return_sale_or_destruction_who":
    "Transferencia, devolución, venta o destrucción, quién lo recibe y el día en que salió. Se registra una vez aprobada la baja.",
  "admin.wizard.guided_deaccession.is_it_finished": "¿Está terminado?",
  "admin.wizard.guided_deaccession.completing_it_says_the_items_have":
    "Completarla indica que los objetos ya salieron. Solo cuando está aprobada, la disposición final registrada y el donante avisado (o no hace falta); los registros publicados deben retirarse primero.",
  "admin.wizard.guided_deaccession.what_is_the_deaccession_number": "¿Cuál es el número de baja?",
  "admin.wizard.guided_deaccession.your_own_reference_like_2026_d":
    "Su propia referencia, como 2026-D-1; no puede haber dos bajas con la misma.",
  "admin.wizard.guided_deaccession.the_deed_s_restrictions_were_read":
    "se leyeron las restricciones de la escritura",
  "admin.wizard.guided_deaccession.the_board_decided_on_decided_on":
    "La junta decidió el {decidedOn} ({minute}){what}",
  "admin.wizard.guided_deaccession.someone_else_approves_it_on_its":
    "Otra persona la aprueba en su página",
  "admin.wizard.guided_deaccession.to_recipient": "a {recipient}",
  "admin.wizard.guided_deaccession.on_disposed_on": "el {disposedOn}",
  "admin.wizard.guided_deaccession.yes_complete_it_now": "Sí, completarla ahora",
  "admin.wizard.guided_deaccession.not_yet": "Todavía no",
  "admin.wizard.guided_deaccession.a_deaccession": "Una baja",
  "admin.wizard.guided_deaccession.add": "Agregar",
  "admin.wizard.guided_deaccession.yes_the_items_have_gone_complete":
    "Sí, los objetos ya salieron: completarla",
  "admin.wizard.guided_deaccession.deaccession_number": "Baja {number}",
  "admin.wizard.guided_deaccession.a_proposed_deaccession_for_someone_else":
    "una baja propuesta, para que otra persona la apruebe en su página",
  "admin.wizard.guided_deaccession.an_approved_deaccession": "una baja aprobada",
  "admin.wizard.guided_deaccession.a_completed_deaccession": "una baja completada",
  "admin.wizard.guided_deaccession.deaccession_number_2": "baja {number}",
  "admin.wizard.guided_deaccession.a_proposed_deaccession": "una baja propuesta",
  "admin.wizard.guided_deaccession.save_the_deaccession": "Guardar la baja",
  "admin.wizard.add_donation.a_gift_to_the_collection": "Una donación para la colección",
  "admin.wizard.add_donation.a_loan_for_study_it_goes": "Un préstamo para estudio (se devuelve)",
  "admin.wizard.add_donation.not_decided_yet": "Aún sin decidir",
  "admin.wizard.add_donation.who_brought_it": "¿Quién lo trajo?",
  "admin.wizard.add_donation.the_donor_is_a_person_or":
    "El donante es una persona u organización que ya está en el catálogo; si no está, agréguela primero con «Agregar una persona».",
  "admin.wizard.add_donation.what_did_they_bring": "¿Qué trajo?",
  "admin.wizard.add_donation.a_line_for_each_thing_or":
    "Una línea por cada cosa o grupo, como 2 faroles de hojalata o una caja de cartas. Las fotos de una donación vienen un paso después.",
  "admin.wizard.add_donation.is_it_a_gift_a_loan":
    "¿Es una donación, un préstamo para estudio o aún no se decide?",
  "admin.wizard.add_donation.a_gift_becomes_an_accession_a":
    "Una donación se convierte en un ingreso. Un préstamo para estudio y un ofrecimiento sin decidir inician una recepción con recibo, para que el propietario tenga constancia en cualquier caso.",
  "admin.wizard.add_donation.spectrum_5_1_object_entry_and":
    "Spectrum 5.1: entrada de objetos y adquisición",
  "admin.wizard.add_donation.any_photos_of_it": "¿Alguna foto?",
  "admin.wizard.add_donation.take_them_on_this_phone_or":
    "Tómelas con este teléfono o elíjalas. Se adjuntan al ingreso, donde solo el personal las ve, para que conste lo que llegó antes de catalogarlo.",
  "admin.wizard.add_donation.when_did_it_arrive": "¿Cuándo llegó?",
  "admin.wizard.add_donation.the_day_it_came_is_the":
    "El día en que llegó es el inicio de su historia. Para algo que debe devolverse o que sigue sin decidirse, los recordatorios usan la fecha límite para devolverlo o decidir.",
  "admin.wizard.add_donation.did_the_donor_ask_for_any": "¿El donante pidió alguna restricción?",
  "admin.wizard.add_donation.closed_for_a_time_no_photography":
    "Cerrado por un tiempo, sin fotografías, solo para la familia: si se anota ahora, se podrá cumplir después.",
  "admin.wizard.add_donation.what_is_its_number": "¿Cuál es su número?",
  "admin.wizard.add_donation.your_own_number_like_2026_014":
    "Su propio número, como 2026.014 para un ingreso o 2026-E-3 para una recepción; no puede haber dos iguales.",
  "admin.wizard.add_donation.does_a_deed_of_gift_still":
    "¿Aún falta firmar una escritura de donación?",
  "admin.wizard.add_donation.a_gift_without_a_signed_deed":
    "Una donación sin escritura firmada mantiene sus registros ocultos al público hasta que se firme una o usted indique que no se necesita.",
  "admin.wizard.add_donation.a_loan_for_study": "Un préstamo para estudio.",
  "admin.wizard.add_donation.offered_not_yet_decided": "Ofrecido; aún sin decidir.",
  "admin.wizard.add_donation.asked_by_the_donor_restrictions":
    "Pedido por el donante: {restrictions}",
  "admin.wizard.add_donation.decide_by_by_on": "Decidir a más tardar el {byOn}.",
  "admin.wizard.add_donation.goes_back": "se devuelve",
  "admin.wizard.add_donation.decide": "decidir",
  "admin.wizard.add_donation.received_on_what_by_by_on":
    "{receivedOn}; {what} a más tardar el {byOn}",
  "admin.wizard.add_donation.none_needed": "No se necesita",
  "admin.wizard.add_donation.to_be_signed": "Por firmar",
  "admin.wizard.add_donation.n_photos": "{n, plural, one {# foto} other {# fotos}}",
  "admin.wizard.add_donation.a_new_donation": "Una nueva donación",
  "admin.wizard.add_donation.choose": "Elegir",
  "admin.wizard.add_donation.yes_a_deed_is_to_be": "Sí, se va a firmar una escritura",
  "admin.wizard.add_donation.no_deed_is_needed": "No se necesita escritura",
  "admin.wizard.add_donation.accession_number": "Ingreso {number}",
  "admin.wizard.add_donation.intake_number": "Recepción {number}",
  "admin.wizard.add_donation.accession_number_2": "ingreso {number}",
  "admin.wizard.add_donation.an_accession_its_deed_of_gift":
    "un ingreso. Su escritura de donación aún está por firmarse",
  "admin.wizard.add_donation.an_accession": "un ingreso",
  "admin.wizard.add_donation.intake_number_2": "recepción {number}",
  "admin.wizard.add_donation.an_intake_with_a_receipt_to":
    "una recepción con un recibo para entregar al propietario",
  "admin.wizard.add_donation.log_the_donation": "Registrar la donación",
  "admin.wizard.deed_of_gift.scan_a_qr_code_the_donor":
    "Escanear un código QR: el donante firma en su propio teléfono",
  "admin.wizard.deed_of_gift.email_the_donor_a_link": "Enviar un enlace al donante por correo",
  "admin.wizard.deed_of_gift.sign_here_on_this_tablet": "Firmar aquí en esta tableta",
  "admin.wizard.deed_of_gift.print_it_sign_with_a_pen":
    "Imprimirla: firmar con pluma y luego escanearla",
  "admin.wizard.deed_of_gift.which_accession_is_the_deed_for": "¿Para qué ingreso es la escritura?",
  "admin.wizard.deed_of_gift.the_deed_is_made_from_an":
    "La escritura se crea a partir de un ingreso: el donante, el día en que llegó y lo que llegó. Si la donación aún no es un ingreso, registre primero la donación.",
  "admin.wizard.deed_of_gift.which_deed_of_gift_form": "¿Qué formulario de escritura de donación?",
  "admin.wizard.deed_of_gift.only_forms_your_organization_has_approved":
    "Solo se ofrecen los formularios que su organización ha aprobado, para que el donante vea un texto ya revisado.",
  "admin.wizard.deed_of_gift.does_the_deed_cover_the_right": "¿La escritura abarca lo que debe?",
  "admin.wizard.deed_of_gift.the_deed_lists_what_the_accession":
    "La escritura enumera lo que, según el ingreso, llegó. Si algo está mal o falta, cámbielo aquí: se guarda en el ingreso.",
  "admin.wizard.deed_of_gift.how_will_the_donor_sign": "¿Cómo firmará el donante?",
  "admin.wizard.deed_of_gift.a_qr_code_an_emailed_link":
    "El código QR, el enlace por correo y la tableta abren el mismo formulario de un solo uso, que vence; el formulario impreso se firma con pluma y se escanea.",
  "admin.wizard.deed_of_gift.as_the_accession_lists_them": "Tal como los enumera el ingreso",
  "admin.wizard.deed_of_gift.a_deed_of_gift": "Una escritura de donación",
  "admin.wizard.deed_of_gift.deed_for_accession_label": "Escritura para {accessionLabel}",
  "admin.wizard.deed_of_gift.the_deed_for_accession_number": "la escritura del ingreso {number}",
  "admin.wizard.deed_of_gift.a_printed_form_waiting_for_its":
    "un formulario impreso en espera de su escaneo",
  "admin.wizard.deed_of_gift.a_link_emailed_to_the_donor":
    "un enlace, enviado por correo al donante",
  "admin.wizard.deed_of_gift.a_one_time_link": "un enlace de un solo uso",
  "admin.wizard.deed_of_gift.send_the_deed": "Enviar la escritura",
  "admin.wizard.add_deed_form.which_form_do_you_want_to": "¿Desde qué formulario quiere empezar?",
  "admin.wizard.add_deed_form.a_starter_has_wording_the_attorney":
    "Un modelo inicial tiene un texto aprobado por el abogado; una copia de uno propio conserva lo que ya definió. En ambos casos empieza como borrador.",
  "admin.wizard.add_deed_form.who_keeps_the_copyright": "¿Quién conserva los derechos de autor?",
  "admin.wizard.add_deed_form.the_donor_can_give_you_the":
    "El donante puede darle los derechos de autor junto con la donación, o conservarlos y darle una licencia para copiar, publicar y compartir. Los dos modelos iniciales tienen un texto aprobado por el abogado para cada caso.",
  "admin.wizard.add_deed_form.what_should_the_form_be_called": "¿Qué nombre tendrá el formulario?",
  "admin.wizard.add_deed_form.staff_see_this_name_when_they":
    "El personal ve este nombre cuando elige un formulario para una donación.",
  "admin.wizard.add_deed_form.whose_name_goes_on_it": "¿Qué nombre figura en él?",
  "admin.wizard.add_deed_form.the_form_says_who_the_donor":
    "El formulario dice a quién hace la donación el donante. El nombre viene de la configuración de su organización, así que cámbielo allí, no en el formulario.",
  "admin.wizard.add_deed_form.can_the_donor_ask_for_restrictions":
    "¿Puede el donante pedir restricciones?",
  "admin.wizard.add_deed_form.some_donors_want_papers_closed_for":
    "Algunos donantes quieren que sus documentos estén cerrados por un tiempo. Omita la pregunta si su organización solo acepta donaciones sin restricciones.",
  "admin.wizard.add_deed_form.does_the_donor_say_what_happens":
    "¿Indica el donante qué pasa con los objetos que usted no conserve?",
  "admin.wizard.add_deed_form.return_them_offer_them_elsewhere_or":
    "Devolverlos, ofrecerlos a otra institución o desecharlos. Evita una conversación más adelante.",
  "admin.wizard.add_deed_form.does_it_look_right": "¿Se ve bien?",
  "admin.wizard.add_deed_form.this_is_the_form_as_it":
    "Así se guardará el formulario, en el teléfono del donante y en la página impresa. Se guarda como borrador, y la persona autorizada para aprobar el texto de las escrituras lo aprueba en su página.",
  "admin.wizard.add_deed_form.the_donor_gives_us_the_copyright":
    "El donante nos da los derechos de autor con la donación",
  "admin.wizard.add_deed_form.the_donor_keeps_it_and_gives":
    "El donante los conserva y nos da una licencia",
  "admin.wizard.add_deed_form.yes_include_it": "Sí, incluirlo",
  "admin.wizard.add_deed_form.no_leave_it_out": "No, omitirlo",
  "admin.wizard.add_deed_form.your_copy_title": "Su copia: {title}",
  "admin.wizard.add_deed_form.a_new_deed_form": "Un nuevo formulario de escritura",
  "admin.wizard.add_deed_form.left_out": "Omitido",
  "admin.wizard.add_deed_form.included": "Incluido",
  "admin.wizard.add_deed_form.saved_as_a_draft_approved_by":
    "Guardado como borrador; lo aprueba la persona que aprueba el texto de las escrituras",
  "admin.wizard.add_deed_form.a_draft_copy_your_changes_weren":
    "una copia en borrador. Sus cambios no se guardaron ({problem}): hágalos en su página",
  "admin.wizard.add_deed_form.a_draft_deed_of_gift_form":
    "un borrador de formulario de escritura de donación, en espera de aprobación",
  "admin.wizard.add_deed_form.save_the_form_for_approval": "Guardar el formulario para aprobación",
  "admin.wizard.loan_cover.insurer_policy_number_to_ends_on":
    "{insurer}, {policyNumber}, hasta {endsOn}",
  "admin.wizard.loan_cover.policy_policy_number": "póliza {policyNumber}",
  "admin.wizard.loan_cover.the_lender": "El prestador",
  "admin.wizard.loan_cover.value_given_for_loan_in_loan":
    "Valor declarado para el préstamo recibido {loanNumber}",
  "admin.wizard.loan_cover.a_policy_not_in_oculus_yet": "Una póliza que aún no está en Oculus",
  "admin.wizard.add_borrow.who_is_lending_it": "¿Quién hace el préstamo?",
  "admin.wizard.add_borrow.the_lender_is_a_person_or":
    "El prestador es una persona u organización que ya está en el catálogo; si no está, agréguela primero con «Agregar una persona».",
  "admin.wizard.add_borrow.why_is_it_being_borrowed": "¿Para qué se pide prestado?",
  "admin.wizard.add_borrow.an_exhibit_research_or_a_photograph":
    "Una exhibición, una investigación o una fotografía: figura en el contrato de préstamo y en el historial del registro.",
  "admin.wizard.add_borrow.from_when_until_when": "¿Desde cuándo y hasta cuándo?",
  "admin.wizard.add_borrow.the_loan_is_overdue_when_the":
    "El préstamo está vencido cuando pasa la fecha final y algún objeto no se ha devuelto.",
  "admin.wizard.add_borrow.which_items_are_coming_and_what":
    "¿Qué objetos vienen y cuáles son los números del prestador?",
  "admin.wizard.add_borrow.each_item_is_a_record_here":
    "Cada objeto es un registro aquí, con el número del prestador al lado, para que regrese al propietario correcto.",
  "admin.wizard.add_borrow.if_it_is_here_already_what":
    "Si ya está aquí, ¿en qué estado de conservación está?",
  "admin.wizard.add_borrow.a_condition_check_at_arrival_is":
    "El retorno se compara con una revisión de estado de conservación hecha a la llegada. Si aún no ha llegado, elija «No estoy seguro»: «Recibir objetos en préstamo» lo preguntará cuando llegue.",
  "admin.wizard.add_borrow.who_insures_it_and_for_how": "¿Quién lo asegura y por cuánto?",
  "admin.wizard.add_borrow.borrowed_things_are_usually_insured_by":
    "Lo prestado suele asegurarlo el prestador o usted. El valor nunca se muestra al público.",
  "admin.wizard.add_borrow.where_will_it_be_kept_and": "¿Dónde se guardará y se mostrará?",
  "admin.wizard.add_borrow.the_lender_usually_asks_and_the":
    "El prestador suele preguntarlo, y la siguiente persona necesita saber dónde está.",
  "admin.wizard.add_borrow.what_is_the_loan_s_number": "¿Cuál es el número del préstamo?",
  "admin.wizard.add_borrow.your_own_reference_like_2026_b":
    "Su propia referencia, como 2026-B-007; no puede haber dos préstamos recibidos con la misma.",
  "admin.wizard.add_borrow.kept_and_shown_kept_at": "Se guarda y se muestra en: {keptAt}.",
  "admin.wizard.add_borrow.insured_by_the_lender": "Asegurado por el prestador.",
  "admin.wizard.add_borrow.insured_by_us_while_it_is":
    "Asegurado por nosotros mientras esté aquí{what}.",
  "admin.wizard.add_borrow.begin_on_to_end_on": "Del {beginOn} al {endOn}",
  "admin.wizard.add_borrow.find_checked_by_checked_by": "{find}, revisado por {checkedBy}",
  "admin.wizard.add_borrow.insured_by_the_lender_2": "Asegurado por el prestador",
  "admin.wizard.add_borrow.insured_by_us": "Asegurado por nosotros",
  "admin.wizard.add_borrow.a_new_loan_in": "Un nuevo préstamo recibido",
  "admin.wizard.add_borrow.choose": "Elegir",
  "admin.wizard.add_borrow.lender_s_number_for_title": "Número del prestador para {title}",
  "admin.wizard.add_borrow.take_title_off_the_loan": "Quitar {title} del préstamo",
  "admin.wizard.add_borrow.add": "Agregar",
  "admin.wizard.add_borrow.the_lender_insures_it": "Lo asegura el prestador",
  "admin.wizard.add_borrow.we_insure_it_while_it_is": "Lo aseguramos nosotros mientras esté aquí",
  "admin.wizard.add_borrow.loan_number": "Préstamo {number}",
  "admin.wizard.add_borrow.loan_in_number": "préstamo recibido {number}",
  "admin.wizard.add_borrow.a_loan_request_n_condition_checks":
    "una solicitud de préstamo. {failed, plural, one {# revisión de estado de conservación no se guardó} other {# revisiones de estado de conservación no se guardaron}}: {failed, plural, one {regístrela} other {regístrelas}} en el objeto",
  "admin.wizard.add_borrow.a_loan_request": "una solicitud de préstamo",
  "admin.wizard.add_borrow.save_the_loan_request": "Guardar la solicitud de préstamo",
  "admin.wizard.loan_move_rules.loan_loan_number_what": "Préstamo {loanNumber}{what}",
  "admin.wizard.loan_move_rules.checked_checked_by_checked_by":
    "{checked}. Revisado por {checkedBy}",
  "admin.wizard.loan_move_rules.choose_at_least_one_item_to":
    "Elija al menos un objeto para mover.",
  "admin.wizard.loan_move_rules.nothing_was_moved_problem": "No se movió nada. {problem}",
  "admin.wizard.loan_moves.spectrum_5_1_lending_objects":
    "Spectrum 5.1: préstamo de objetos a terceros",
  "admin.wizard.loan_moves.which_loan_is_leaving": "¿Qué préstamo va a salir?",
  "admin.wizard.loan_moves.only_an_agreed_loan_can_leave":
    "Solo puede salir un préstamo acordado: registre primero el contrato firmado en la página del préstamo.",
  "admin.wizard.loan_moves.which_items_are_going_now": "¿Qué objetos salen ahora?",
  "admin.wizard.loan_moves.a_loan_can_leave_in_more":
    "Un préstamo puede salir en más de un viaje. Lo que se queda aún se le debe al prestatario.",
  "admin.wizard.loan_moves.what_condition_is_each_item_in":
    "¿En qué estado de conservación está cada objeto al salir?",
  "admin.wizard.loan_moves.this_is_what_its_return_is":
    "Con esto se compara su retorno, y es lo que usted muestra si regresa dañado.",
  "admin.wizard.loan_moves.where_at_the_borrower_s_is": "¿A qué lugar del prestatario va?",
  "admin.wizard.loan_moves.the_move_log_then_says_where":
    "Así el registro de traslados indica dónde está cada objeto mientras está fuera.",
  "admin.wizard.loan_moves.what_day_does_it_leave": "¿Qué día sale?",
  "admin.wizard.loan_moves.the_day_it_leaves_your_care":
    "El día en que sale de su cuidado, dentro de las fechas del préstamo.",
  "admin.wizard.loan_moves.how_is_it_going": "¿Cómo va a viajar?",
  "admin.wizard.loan_moves.the_courier_the_crate_who_carried":
    "El mensajero, la caja de embalaje, quién lo llevó: se guarda con el traslado.",
  "admin.wizard.loan_moves.which_loan_has_arrived": "¿Qué préstamo ha llegado?",
  "admin.wizard.loan_moves.only_an_agreed_loan_can_arrive":
    "Solo puede llegar un préstamo acordado: registre primero el contrato firmado en la página del préstamo.",
  "admin.wizard.loan_moves.spectrum_5_1_borrowing_objects":
    "Spectrum 5.1: préstamo de objetos recibidos",
  "admin.wizard.loan_moves.which_items_are_here": "¿Qué objetos están aquí?",
  "admin.wizard.loan_moves.check_each_against_the_lender_s":
    "Coteje cada uno con el número del prestador, que aparece entre paréntesis. Desmarque los que no hayan llegado.",
  "admin.wizard.loan_moves.what_condition_is_each_item_in_2":
    "¿En qué estado de conservación está cada objeto al llegar?",
  "admin.wizard.loan_moves.this_is_what_you_compare_with":
    "Con esto comparará antes de devolverlo. Avise ahora al prestador de todo lo que encuentre.",
  "admin.wizard.loan_moves.where_are_you_putting_it": "¿Dónde lo va a colocar?",
  "admin.wizard.loan_moves.the_room_shelf_or_case_it":
    "La sala, el estante o la vitrina donde se guardará, para que cualquiera pueda encontrarlo.",
  "admin.wizard.loan_moves.what_day_did_it_arrive": "¿Qué día llegó?",
  "admin.wizard.loan_moves.the_day_it_came_into_your":
    "El día en que quedó bajo su cuidado, dentro de las fechas del préstamo.",
  "admin.wizard.loan_moves.what_is_the_entry_number_and":
    "¿Cuál es el número de entrada y cómo llegó?",
  "admin.wizard.loan_moves.this_makes_an_intake_with_a":
    "Esto crea una recepción con un recibo para el prestador, con devolución en la fecha final del préstamo. Requiere el rol de Relaciones con donantes; elija «No estoy seguro» para omitirlo.",
  "admin.wizard.loan_moves.spectrum_5_1_object_entry": "Spectrum 5.1: entrada de objetos",
  "admin.wizard.loan_moves.anything_to_note_about_the_journey": "¿Algo que anotar sobre el viaje?",
  "admin.wizard.loan_moves.which_loan_is_going_back": "¿Qué préstamo se devuelve?",
  "admin.wizard.loan_moves.your_items_coming_home_or_borrowed":
    "Sus objetos que regresan, o los objetos prestados que vuelven a su prestador.",
  "admin.wizard.loan_moves.which_items_are_going_back_now": "¿Qué objetos se devuelven ahora?",
  "admin.wizard.loan_moves.untick_any_that_aren_t_here":
    "Desmarque los que aún no estén aquí: el préstamo sigue abierto, y vencido una vez que pase su fecha final, hasta que se devuelva cada uno.",
  "admin.wizard.loan_moves.what_condition_is_each_item_in_3":
    "¿En qué estado de conservación está cada objeto ahora?",
  "admin.wizard.loan_moves.compare_it_with_what_was_found":
    "Compárelo con lo que se observó antes, que aparece junto a cada uno. Hágalo antes de que alguien firme de recibido.",
  "admin.wizard.loan_moves.where_is_it_going": "¿A dónde va?",
  "admin.wizard.loan_moves.the_shelf_or_room_it_goes":
    "El estante o la sala a donde regresa, o la dirección del prestador si es algo prestado.",
  "admin.wizard.loan_moves.what_day_did_it_go_back": "¿Qué día se devolvió?",
  "admin.wizard.loan_moves.the_day_it_came_home_or":
    "El día en que regresó, o el día en que salió hacia su prestador.",
  "admin.wizard.loan_moves.how_did_it_travel": "¿Cómo viajó?",
  "admin.wizard.loan_moves.sent_out": "enviado",
  "admin.wizard.loan_moves.gone_back": "devuelto",
  "admin.wizard.loan_moves.a_loan": "Un préstamo",
  "admin.wizard.loan_moves.loan_loan_number": "Préstamo {loanNumber}",
  "admin.wizard.loan_moves.loan_loan_number_2": "préstamo {loanNumber}",
  "admin.wizard.loan_moves.done_n_items": "{done}: {n, plural, one {# objeto} other {# objetos}}",
  "admin.wizard.add_team_member.catalog_describe_items_and_people":
    "Catalogar: describir objetos y personas",
  "admin.wizard.add_team_member.scan_attach_photographs_and_scans":
    "Digitalizar: adjuntar fotografías y escaneos",
  "admin.wizard.add_team_member.review_check_others_work_and_publish":
    "Revisar: comprobar el trabajo de otros y publicarlo",
  "admin.wizard.add_team_member.work_with_donors_gifts_deeds_and":
    "Trabajar con donantes: donaciones, escrituras y agradecimientos",
  "admin.wizard.add_team_member.manage_the_site_its_settings_and":
    "Administrar el sitio: su configuración y sus personas",
  "admin.wizard.add_team_member.only_look_see_records_change_nothing":
    "Solo mirar: ver registros sin cambiar nada",
  "admin.wizard.add_team_member.who_is_joining_the_team": "¿Quién se une al equipo?",
  "admin.wizard.add_team_member.an_invitation_goes_only_to_the":
    "La invitación va solo a la dirección que usted escriba; su enlace nunca se muestra aquí.",
  "admin.wizard.add_team_member.what_will_they_do": "¿Qué va a hacer?",
  "admin.wizard.add_team_member.each_job_is_a_role_and":
    "Cada tarea es un rol, y el rol decide qué puede ver y cambiar la persona.",
  "admin.wizard.add_team_member.on_which_site": "¿En qué sitio?",
  "admin.wizard.add_team_member.a_role_works_on_one_site":
    "Un rol funciona en un sitio o en todos los sitios.",
  "admin.wizard.add_team_member.the_whole_catalog_or_one_part": "¿Todo el catálogo o una parte?",
  "admin.wizard.add_team_member.a_role_can_be_limited_to":
    "Un rol se puede limitar a un fondo, serie o colección y todo lo archivado allí. Omita esto para dar todo el catálogo.",
  "admin.wizard.add_team_member.invite_email": "Invitar a {email}",
  "admin.wizard.add_team_member.only_scope_label": "Solo {scopeLabel}",
  "admin.wizard.add_team_member.the_whole_catalog": "Todo el catálogo",
  "admin.wizard.add_team_member.every_site": "Todos los sitios",
  "admin.wizard.add_team_member.a_site_you_manage": "Un sitio que usted administra",
  "admin.wizard.add_team_member.the_part_you_chose": "la parte que eligió",
  "admin.wizard.add_team_member.limited_to_scope_label": "(limitado a {scopeLabel})",
  "admin.wizard.add_team_member.the_invitation_to_email_they_get":
    "la invitación a {email}. Recibirá el rol de {role}{what} cuando se una",
  "admin.wizard.add_team_member.the_person": "la persona",
  "admin.wizard.add_team_member.user_label_as_role": "{userLabel} como {role}",
  "admin.wizard.add_team_member.adding_someone_to_the_team": "Agregar a alguien al equipo",
  "admin.wizard.add_team_member.a_new_team_member": "Un nuevo miembro del equipo",
  "admin.wizard.add_team_member.someone_new_invite_them_by_email":
    "Alguien nuevo: invitarlo por correo",
  "admin.wizard.add_team_member.someone_already_in_the_organization":
    "Alguien que ya está en la organización",
  "admin.wizard.add_team_member.one_part_a_fonds_series_or":
    "Una parte: un fondo, serie o colección",
  "admin.wizard.add_team_member.choose": "Elegir",
  "admin.wizard.add_team_member.send_the_invitation_or_give_the":
    "Enviar la invitación o dar el rol",
  "admin.settings.profiles.tab": "Perfiles de colección",
  "admin.settings.profiles.title": "Perfiles de colección",
  "admin.settings.profiles.intro":
    "Un perfil es un conjunto listo de plantillas, tipos de registro e informes para un tipo de colección. Elija todos los que quiera. Agregar un perfil solo añade: sus propias plantillas, tipos de registro y registros nunca se cambian ni se quitan, así que puede agregar otro más adelante.",
  "admin.settings.profiles.default": "(la opción habitual para una sociedad histórica)",
  "admin.settings.profiles.record_types": "Tipos de registro: {types}.",
  "admin.settings.profiles.reports": "Informes para todo el personal: {reports}.",
  "admin.settings.profiles.report_has": "{name} (ya lo tiene)",
  "admin.settings.profiles.done_reports":
    "{count, plural, one {Se agregó # informe} other {Se agregaron # informes}} a la página Informes.",
  "admin.settings.profiles.unfit_reports":
    "{count, plural, one {Se omitió # informe} other {Se omitieron # informes}}: su propio formulario no tiene todos los campos que {count, plural, one {usa} other {usan}}.",
  "admin.settings.profiles.stage_set": "Etapas de trabajo: {label} ({stages}).",
  "admin.settings.profiles.stage_set_kept":
    "Etapas de trabajo: {label} ({stages}), no agregadas: este tipo de registro ya tiene etapas de trabajo.",
  "admin.settings.profiles.done_stage_sets":
    "{count, plural, one {Se agregó # conjunto de etapas de trabajo.} other {Se agregaron # conjuntos de etapas de trabajo.}}",
  "admin.settings.profiles.state.applied": "todo agregado",
  "admin.settings.profiles.state.partly": "agregado en parte",
  "admin.settings.profiles.state.not_applied": "no agregado",
  "admin.settings.profiles.apply": "Agregar los perfiles elegidos",
  "admin.settings.profiles.reauth": "Para agregar perfiles",
  "admin.settings.profiles.unreadable": "No se pudieron leer los perfiles: {problem}",
  "admin.settings.profiles.done":
    "Se agregaron {templates, plural, one {# plantilla} other {# plantillas}} y {types, plural, one {# tipo de registro} other {# tipos de registro}}. {kept, plural, =0 {No se cambió nada de lo que ya tenía.} one {# elemento que ya tenía se dejó como estaba.} other {# elementos que ya tenía se dejaron como estaban.}}",
  "admin.settings.template_form.short_text": "Texto corto",
  "admin.settings.template_form.long_text": "Texto largo",
  "admin.settings.template_form.date_edtf": "Fecha (EDTF)",
  "admin.settings.template_form.pick_list": "Lista de opciones",
  "admin.settings.template_form.subject_or_term": "Materia o término",
  "admin.settings.template_form.id_number": "Número de ID",
  "admin.settings.template_form.web_link": "Enlace web",
  "admin.settings.template_form.rights_statement": "Declaración de derechos",
  "admin.settings.template_form.place": "Lugar",
  "admin.settings.template_form.link_to_another_record": "Enlace a otro registro",
  "admin.settings.template_form.group_of_fields_filled_in_together":
    "Grupo de campos (se llenan juntos)",
  "admin.settings.template_form.number": "Número",
  "admin.settings.template_form.measurement": "Medida",
  "admin.settings.template_form.money_staff_only": "Dinero (solo personal)",
  "admin.settings.template_form.yes_or_no": "Sí o no",
  "admin.settings.template_form.length_of_time": "Duración",
  "admin.settings.template_form.map_coordinates": "Coordenadas geográficas",
  "admin.settings.template_form.email_address_staff_only":
    "Dirección de correo electrónico (solo personal)",
  "admin.settings.template_form.phone_number_staff_only": "Número de teléfono (solo personal)",
  "admin.settings.template_form.screen_index": "Pantalla {index}",
  "admin.settings.template_form.field_index": "Campo {index}",
  "admin.settings.bags.value_kb": "{value} KB",
  "admin.settings.bags.to_fixed_mb": "{toFixed} MB",
  "admin.settings.bags.to_fixed_gb": "{toFixed} GB",
  "admin.settings.identifier_type_form.records_may_share_a_number":
    "Los registros pueden compartir un número",
  "admin.settings.identifier_type_form.no_two_records_at_once": "Nunca en dos registros a la vez",
  "admin.settings.identifier_type_form.never_reused_even_after_a_number":
    "Nunca se reutiliza, ni siquiera después de retirar un número",
  "admin.settings.identifier_type_form.typed_in_by_staff": "Lo escribe el personal",
  "admin.settings.identifier_type_form.year_then_a_number_that_restarts":
    "Año y luego un número que se reinicia cada año (2026.015)",
  "admin.settings.identifier_type_form.a_fixed_start_then_a_running":
    "Un inicio fijo y luego un número consecutivo (DHS-0001)",
  "admin.settings.identifier_type_form.year_separator_repeat": "Año{separator}{repeat}",
  "admin.settings.identifier_type_form.typed_in": "Escrito a mano",
  "admin.settings.download_parts.stopped_at_part_part_code": "Se detuvo en la parte {part}: {code}",
  "admin.settings.preservation.value_kb": "{value} KB",
  "admin.settings.preservation.to_fixed_mb": "{toFixed} MB",
  "admin.settings.preservation.to_fixed_gb": "{toFixed} GB",
  "deleted.nav": "Registros eliminados",
  "deleted.title": "Registros eliminados",
  "deleted.lead":
    "Registros eliminados que aún puede recuperar. Un registro vuelve como borrador con su historial, y nunca se publica de nuevo por sí solo. Tanto la eliminación como la restauración quedan en su historial y en el registro de auditoría.",
  "deleted.days_line":
    "Una eliminación se puede deshacer durante {days} días; después se vuelve definitiva en menos de una hora y ya no se puede restaurar.",
  "deleted.none": "No hay registros eliminados que pueda restaurar.",
  "deleted.caption": "Registros eliminados, la eliminación más reciente primero",
  "deleted.col_record": "Registro",
  "deleted.col_deleted": "Eliminado",
  "deleted.col_until": "Se puede restaurar hasta",
  "deleted.col_action": "Restaurar",
  "deleted.by_line": "{when}, por {who}",
  "deleted.reason": "Motivo: {reason}",
  "deleted.restore": "Restaurar…",
  "deleted.restore_label": "Restaurar {title}…",
  "deleted.confirm_label": "Restaurar {title}",
  "deleted.confirm": "Vuelve como borrador.",
  "deleted.confirm_no_links":
    "Todos los enlaces que tenía siguen apuntando a un registro existente.",
  "deleted.confirm_links":
    "Se quitarán los enlaces a registros eliminados desde entonces: {links}.",
  "deleted.dropped_field": "{field} ({count})",
  "deleted.restore_now": "Restaurar como borrador",
  "deleted.cancel": "Cancelar",
  "deleted.restored": "{title} está de vuelta, como borrador.",
  "deleted.restored_dropped": "Enlaces quitados: {links}.",
  "deleted.open_record": "Abrirlo",
  "deleted.files_title": "Archivos quitados antes de que se eliminara",
  "deleted.files_lead":
    "Estos archivos se le quitaron en los días previos a su eliminación, y es posible que sus copias sigan en el servidor. Recupere los que quiera; cada uno vuelve con su nombre anterior y se revisa de nuevo como cualquier archivo subido.",
  "deleted.file_removed": "quitado {when}",
  "deleted.files_bring_back": "Recuperar los archivos marcados",
  "deleted.files_back": "{count} archivo(s) recuperado(s).",
  "deleted.files_held":
    "Algunos esperan aprobación antes de que los sitios públicos los muestren, como cualquier archivo nuevo de un registro publicado.",
  "deleted.files_gone":
    "{count} no se pudieron recuperar: sus copias ya no están en el servidor. Súbalos de nuevo si los tiene.",
  "deleted.more": "Mostrar más",
  "deleted.days_title": "Días en que se puede deshacer una eliminación",
  "deleted.days_label": "Días",
  "deleted.days_help":
    "De 1 a 365; 30 si no se define. Al reducirlo, los registros eliminados hace más tiempo quedan fuera de alcance de inmediato y sus eliminaciones se vuelven definitivas en menos de una hora; al aumentarlo, nunca se recupera una eliminación ya definitiva.",
  "deleted.days_save": "Guardar",
  "deleted.days_saved": "Guardado.",
  "deleted.days_conflict":
    "Mientras tanto, otra persona cambió la Configuración del sistema. Vuelva a cargar la página e intente de nuevo.",
  "deleted.days_reauth": "Para cambios en la Configuración del sistema",
  "nomenclature.open": "Buscar {field} en Nomenclature",
  "nomenclature.group": "Términos de Nomenclature para {field}",
  "nomenclature.search_label": "Palabras del nombre del objeto",
  "nomenclature.search_help":
    "En cualquier orden, como jarra agua. Al elegir un término se llenan la categoría, la clase y la subclase donde el formulario las tenga. Un nombre que no esté en la lista se puede escribir en el campo como término local.",
  "nomenclature.attribution":
    "Nomenclature for Museum Cataloging, AASLH y Canadian Heritage Information Network (CHIN), CC BY 4.0, nomenclature.info",
  "nomenclature.search": "Buscar",
  "nomenclature.close": "Cerrar",
  "nomenclature.results": "Términos de Nomenclature encontrados",
  "nomenclature.likely":
    "Términos de Nomenclature que probablemente corresponden al nombre del campo",
  "nomenclature.no_likely":
    "Ningún término de Nomenclature comparte una palabra con el nombre del campo. Busque otras palabras o consérvelo como término local.",
  "nomenclature.pick": "Usar {label}",
  "nomenclature.no_match":
    "Ningún término de Nomenclature tiene todas estas palabras. Pruebe con menos palabras o escriba el nombre en el campo como término local.",
  "nomenclature.none_loaded":
    "Aún no hay términos de Nomenclature cargados en esta instalación. Quien administre el servidor los carga una vez desde un archivo de Nomenclature, como propietario de la base de datos, con npm run nomenclature:load; hasta entonces, escriba el nombre como término local.",
  "site_setup.title": "Configurar un sitio paso a paso",
  "site_setup.link": "Configurar un sitio paso a paso",
  "site_setup.link_help":
    "Una forma guiada de crear un sitio: su tipo, nombre y dirección, lo que va a catalogar y quién puede verlo.",
  "site_setup.reauth": "Para configurar un sitio",
  "site_setup.kind_title": "¿Qué tipo de sitio es?",
  "site_setup.kind_legend": "Tipo de sitio",
  "site_setup.kind.archive": "Archivo",
  "site_setup.kind.archive_help":
    "Documentos, fotografías y registros descritos en colecciones y series. Sugiere el perfil de historia local: plantillas de instrumentos de descripción, objetos, personas y lugares.",
  "site_setup.kind.library": "Biblioteca",
  "site_setup.kind.library_help":
    "Libros y otras publicaciones que se prestan o se leen en el lugar. Sugiere el perfil de biblioteca pequeña: libros, publicaciones seriadas y sus ejemplares.",
  "site_setup.kind.museum": "Museo",
  "site_setup.kind.museum_help":
    "Objetos con sus autores, historia y almacenamiento. Sugiere el perfil de historia local; se pueden agregar además bellas artes, antropología o historia natural.",
  "site_setup.kind.exhibit": "Solo exhibiciones",
  "site_setup.kind.exhibit_help":
    "Páginas públicas y exposiciones que muestran registros guardados en sus otros sitios. No sugiere plantillas nuevas.",
  "site_setup.kind_later":
    "El tipo solo sugiere lo que marcan los pasos siguientes. No se guarda nada de él, y cada elección se puede cambiar después.",
  "site_setup.name_title": "Su nombre y dirección pública",
  "site_setup.address_own_host":
    "En este servidor, la dirección pública de cada sitio es su propio host, definido en la configuración del servidor (OCULUS_PUBLIC_SITES). «Revisar mi configuración» indica si el sitio nuevo aún necesita uno.",
  "site_setup.address_help":
    "Las páginas públicas del sitio estarán en {address}. Letras minúsculas, dígitos y guiones sencillos. Déjelo vacío para crear una a partir del nombre del sitio.",
  "site_setup.belongs_to":
    "Pertenecerá a {organization}. Para un sitio de otra organización, use «Agregar un sitio» en Configuración del sistema › Sitios.",
  "site_setup.create": "Crear el sitio",
  "site_setup.created":
    "Se creó el sitio «{name}», con páginas en borrador, menús y un pie de página.",
  "site_setup.created_at": "Sus páginas públicas están en {address}.",
  "site_setup.name_later":
    "Cambie su nombre o su dirección más adelante en Configuración del sistema › Sitios.",
  "site_setup.catalog_title": "¿Qué va a catalogar?",
  "site_setup.catalog_lead":
    "Plantillas y tipos de registro listos para el tipo de colección. La opción habitual para este tipo de sitio está marcada. Agregar un perfil solo añade lo que su organización aún no tiene, para todos sus sitios, y nunca cambia lo suyo.",
  "site_setup.profile_has": "{profile} (ya agregado)",
  "site_setup.add_profiles": "Agregar los perfiles marcados",
  "site_setup.profiles_added":
    "Se agregaron {templates, plural, one {# plantilla} other {# plantillas}} y {types, plural, one {# tipo de registro} other {# tipos de registro}}.",
  "site_setup.catalog_later":
    "Agregue más adelante en Configuración del sistema › Perfiles de colección, y cambie las plantillas en Plantillas y Tipos de registro. También puede continuar sin agregar ninguno.",
  "site_setup.access_title": "¿Quién puede ver el sitio público?",
  "site_setup.access_legend": "Quién puede verlo",
  "site_setup.access.restricted": "Solo el personal por ahora",
  "site_setup.access.restricted_help":
    "Cerrado al público mientras lo completa: cada página dice que el sitio está restringido y nada más. La opción habitual para un sitio nuevo.",
  "site_setup.access.password": "Contraseña",
  "site_setup.access.password_help":
    "Los visitantes ingresan primero la contraseña del sitio. Désela solo a quienes deban verlo.",
  "site_setup.access.open": "Abierto",
  "site_setup.access.open_help": "Cualquiera puede ver las páginas que usted publique.",
  "site_setup.access_no_password":
    "Este sitio aún no tiene contraseña, así que permanece cerrado a los visitantes hasta que un administrador del sistema defina una en Configuración del sistema › Sitios.",
  "site_setup.access_save": "Conservar esta opción",
  "site_setup.access_saved": "Quién puede verlo: {choice}.",
  "site_setup.access_later": "Cámbielo más adelante en la Configuración del sitio.",
  "site_setup.finish_title": "Revisar y abrir",
  "site_setup.finish_lead": "«{name}» está listo para completar.",
  "site_setup.finish_no_profiles": "No se agregó ningún perfil de colección.",
  "site_setup.finish_access_unchanged": "Quién puede verlo quedó como estaba.",
  "site_setup.finish_drafts":
    "Sus páginas iniciales son borradores: complete el texto entre corchetes en Diseño del sitio y luego publique.",
  "site_setup.later_title": "Qué sigue y dónde cambiar las cosas después",
  "site_setup.later_design": "Diseño del sitio: su apariencia, páginas, menús y pie de página",
  "site_setup.later_settings":
    "Configuración del sitio: quién puede verlo, opciones de derechos y más",
  "site_setup.later_ids": "Números de ID: cómo se numeran sus registros",
  "site_setup.later_publishing":
    "Publicación: el paso de aprobación y la comprobación de accesibilidad",
  "site_setup.later_people": "Personas: invite personas y deles roles en este sitio",
  "site_setup.no_address_yet":
    "Aún no tiene dirección pública, así que no hay sitio público que abrir.",
  "site_setup.view_public_site": "Ver el sitio público",
  "site_setup.first_item": "Catalogar su primer objeto",
  "nagpra.files.kept": "Oculto a la vista (NAGPRA)",
  "nagpra.files.kept_note":
    "Este registro está marcado como posiblemente relacionado con NAGPRA. Sus archivos aparecen en la lista, pero solo alguien con acceso a NAGPRA puede abrirlos, previsualizarlos o descargarlos.",
  "site_setup.ids_title": "¿Cómo va a numerar las cosas?",
  "site_setup.ids_lead":
    "Los números de ID se comparten entre todos los sitios de su organización. Cada tipo de número lo escribe el personal o se asigna en orden, y aquí se muestra el primer número que asigna.",
  "site_setup.ids_none": "Su organización aún no tiene números de ID.",
  "site_setup.ids_list": "Los números de ID de su organización",
  "site_setup.ids_typed": "{name}: lo escribe el personal",
  "site_setup.ids_auto": "{name}: se asigna en orden, a partir de {first}",
  "site_setup.ids_new": "Agregar una forma de numerar",
  "site_setup.ids_name": "Su nombre",
  "site_setup.ids_name_help": "Por ejemplo, Número de ingreso o Número de biblioteca.",
  "site_setup.ids_style": "Cómo se ven los números",
  "site_setup.ids_style.prefix": "Un inicio fijo y luego un número consecutivo (DPL1, DHS-0001)",
  "site_setup.ids_style.year": "El año y luego un número que se reinicia cada año (2026.001)",
  "site_setup.ids_start": "El inicio fijo",
  "site_setup.ids_start_help": "Letras y signos como DPL o DHS-. No puede terminar en un dígito.",
  "site_setup.ids_digits": "Dígitos del número consecutivo",
  "site_setup.ids_digits_help":
    "De 1 a {most}. Los números más cortos se rellenan con ceros: con 4 dígitos queda 0001.",
  "site_setup.ids_start_digit":
    "El inicio fijo no puede terminar en un dígito, o no se podrían distinguir los números de él.",
  "site_setup.ids_preview_waiting": "El primer número se mostrará aquí.",
  "site_setup.ids_preview": "El primer número será {first}.",
  "site_setup.ids_add": "Agregar esta forma de numerar",
  "site_setup.ids_added": "Se agregó {name}.",
  "site_setup.ids_later":
    "Cambie esto más adelante, o agregue una comprobación de formato, en Configuración del sistema › Números de ID. Los nuevos son solo para el personal y nunca reutilizan un número hasta que usted lo cambie allí.",
  "site_setup.publishing_title": "Derechos y publicación",
  "site_setup.approval_title": "El paso de aprobación",
  "site_setup.approval_on": "Los registros se revisan antes de publicarse",
  "site_setup.approval_help":
    "Cuando está activado, los editores envían los registros a revisión y un revisor los publica. Se aplica a todos los sitios de su organización.",
  "site_setup.approval_save": "Conservar esta opción",
  "site_setup.approval_saved_on": "El paso de aprobación está activado.",
  "site_setup.approval_saved_off": "El paso de aprobación está desactivado.",
  "site_setup.rights_default":
    "La declaración de derechos de un registro se elige al catalogarlo, entre las opciones marcadas arriba; no hay una declaración predeterminada que definir.",
  "site_setup.accessibility":
    "La comprobación de accesibilidad siempre está activa: cada página, tema y color se comprueba según WCAG 2.2 AA antes de publicarse, y todo lo que no la pase espera hasta que se corrija.",
  "site_setup.publishing_later":
    "Cambie el paso de aprobación más adelante en Configuración del sistema › Publicación, y las opciones de derechos en la Configuración del sitio.",
  "site_setup.look_title": "¿Qué apariencia debe tener?",
  "site_setup.look_lead":
    "Un tema define los colores, las fuentes y los diseños del sitio público, y pasa la comprobación de accesibilidad tal como viene. Al elegir uno, se aplica de inmediato a este sitio; sus páginas siguen como borradores.",
  "site_setup.look_legend": "Tema",
  "site_setup.look_current": "{name} (el tema de este sitio)",
  "site_setup.look_starter": "{name} (se instala cuando lo elija)",
  "site_setup.look_use": "Usar este tema",
  "site_setup.look_saved": "Su tema: {name}.",
  "site_setup.look_warnings":
    "La comprobación de accesibilidad encontró cosas que pueden dificultar el uso del sitio con {name}:",
  "site_setup.look_anyway": "Usarlo de todos modos",
  "site_setup.look_later":
    "Cambie el tema, sus colores, fuentes y logotipo más adelante en Diseño del sitio › Temas y Configuración del tema.",
  "site_setup.finish_look_unchanged": "Su tema quedó como estaba.",
  "site_setup.title_site": "Configurar «{name}» paso a paso",
  "site_setup.site_link": "Configurar este sitio paso a paso",
  "site_setup.site_managers_only":
    "Solo los administradores de este sitio y del sistema pueden configurarlo.",
  "site_setup.pages_title": "Sus páginas iniciales",
  "site_setup.pages_lead":
    "El sitio empieza con páginas en borrador cuyo texto entre corchetes le toca completar. Nada se muestra al público hasta que lo publique.",
  "site_setup.pages_list": "Las páginas del sitio",
  "site_setup.pages_page": "{title} ({address})",
  "site_setup.pages_legal_all":
    "Tiene su aviso de privacidad, términos de uso y declaración de accesibilidad.",
  "site_setup.pages_legal_title": "Páginas legales a partir del texto aprobado",
  "site_setup.pages_legal_lead":
    "Agregue {pages} a partir del texto inicial que aprobó el abogado de su organización, como borradores enlazados desde el pie de cada página una vez publicados.",
  "site_setup.pages_features": "Incluir los párrafos sobre lo que usa este sitio",
  "site_setup.pages_legal_add": "Agregar las páginas legales",
  "site_setup.pages_added":
    "{count, plural, one {Se agregó # página} other {Se agregaron # páginas}} a los borradores.",
  "site_setup.pages_later":
    "Complete las palabras entre corchetes, cambie las páginas y publíquelas en Diseño del sitio › Páginas.",
  "site_setup.people_title": "¿Quién trabaja aquí?",
  "site_setup.people_lead":
    "Dé a las personas un rol en este sitio. Un rol indica lo que pueden hacer aquí: catalogar, revisar, administrar el sitio, etc.",
  "site_setup.people_none":
    "Todavía nadie tiene un rol en este sitio, aparte de los administradores del sistema.",
  "site_setup.people_list": "Personas con un rol aquí",
  "site_setup.people_row": "{name}: {roles}",
  "site_setup.people_give": "Dar un rol aquí a alguien",
  "site_setup.people_person": "Persona",
  "site_setup.people_choose_person": "Elija una persona",
  "site_setup.people_role": "Rol",
  "site_setup.people_choose_role": "Elija un rol",
  "site_setup.people_role_help": "Solo se ofrecen los roles que usted puede dar.",
  "site_setup.people_give_button": "Dar el rol",
  "site_setup.people_given": "{name} ahora tiene el rol de {role} en este sitio.",
  "site_setup.people_invite": "Invitar a alguien nuevo",
  "site_setup.people_email": "Su dirección de correo electrónico",
  "site_setup.people_invite_help":
    "Recibirá un correo con un enlace válido por 7 días. Dele un rol aquí una vez que haya aceptado.",
  "site_setup.people_invite_button": "Enviar la invitación",
  "site_setup.people_invited": "Se está enviando una invitación a {email}.",
  "site_setup.people_later": "Cambie los roles más adelante en Personas.",
  "site_setup.address_check": "Comprobar la dirección",
  "site_setup.address_answers": "{address} responde.",
  "site_setup.address_not_yet":
    "La dirección aún no responde (el servidor indicó {status}). Revise la configuración del servidor o pregunte a quien lo administra.",
  "site_setup.address_unreachable":
    "No se pudo acceder a la dirección. Revise la configuración del servidor o pregunte a quien lo administra.",
  "site_setup.address_elsewhere":
    "{address} está en un host propio, que esta página no puede comprobar. Abra «Ver el sitio público» para ver si responde.",
  "nagpra.docs.title": "Resúmenes e inventarios",
  "nagpra.docs.lead":
    "Resúmenes e inventarios NAGPRA de todos los sitios que usted puede ver, con el plazo más próximo primero. Oculus calcula los plazos de la norma y le avisa 90 y 30 días antes; no se envía nada. No es asesoría legal.",
  "nagpra.docs.by_deadline": "Por plazo (hoy es {today})",
  "nagpra.docs.none": "Todavía no hay resúmenes ni inventarios.",
  "nagpra.docs.unknown_site": "Otro sitio",
  "nagpra.docs.kind.summary": "Resumen",
  "nagpra.docs.kind.inventory": "Inventario",
  "nagpra.docs.kind_label": "Resumen o inventario",
  "nagpra.docs.due": "vence el {day}",
  "nagpra.docs.completed": "completado el {day}",
  "nagpra.docs.entries": "{count, plural, one {# entrada} other {# entradas}}",
  "nagpra.docs.extension_waiting": "Una prórroga espera decisión.",
  "nagpra.docs.reminder.overdue": "El plazo, {day}, ya pasó.",
  "nagpra.docs.reminder.within_30_days": "Vence en un máximo de 30 días, el {day}.",
  "nagpra.docs.reminder.within_90_days": "Vence en un máximo de 90 días, el {day}.",
  "nagpra.docs.notice_reminder": "Aviso de conclusión de inventario: {text}",
  "nagpra.docs.notice_due": "El aviso de conclusión de inventario vence el {day}.",
  "nagpra.docs.start": "Iniciar un resumen o inventario",
  "nagpra.docs.site": "Sitio",
  "nagpra.docs.start_button": "Iniciarlo",
  "nagpra.docs.day_help": "Un día, en formato AAAA-MM-DD.",
  "nagpra.docs.situation.acquired": "Adquirido (incluye una transferencia)",
  "nagpra.docs.situation.located": "Localizado (se creía perdido)",
  "nagpra.docs.situation.federal_funds": "Recibió fondos federales por primera vez",
  "nagpra.docs.situation.submitted_before_2024":
    "Presentado antes de la norma de 2024, sin aviso publicado",
  "nagpra.docs.fields": "Detalles y plazo",
  "nagpra.docs.field.title": "Título",
  "nagpra.docs.field.situation": "Qué inició el plazo",
  "nagpra.docs.field.situation_on": "Día en que empezó el plazo",
  "nagpra.docs.field.description": "Descripción (para un resumen, el número estimado de objetos)",
  "nagpra.docs.field.location": "De dónde se retiraron",
  "nagpra.docs.field.acquisition": "Cómo se adquirieron",
  "nagpra.docs.field.hazards": "Sustancias peligrosas que se sabe que se usaron",
  "nagpra.docs.field.other": "Otra información",
  "nagpra.docs.field.due_on": "Plazo fijado a mano (déjelo vacío para calcularlo)",
  "nagpra.docs.due_help": "Calculado según la norma: {day}.",
  "nagpra.docs.field.completed_on": "Día en que se completó (déjelo vacío si no se ha completado)",
  "nagpra.docs.save": "Guardar",
  "nagpra.docs.due_source.worked_out": "plazo calculado",
  "nagpra.docs.due_source.staff": "plazo fijado a mano",
  "nagpra.docs.due_source.extension": "plazo cambiado por una prórroga",
  "nagpra.docs.entries_title": "Entradas",
  "nagpra.docs.totals_inventory":
    "En total: {individuals} individuos, {objects} objetos funerarios asociados.",
  "nagpra.docs.totals_summary": "En total: {objects} objetos.",
  "nagpra.docs.no_entries": "Todavía no hay registros en la lista.",
  "nagpra.docs.col.record": "Registro",
  "nagpra.docs.col.individuals": "Individuos",
  "nagpra.docs.col.objects": "Objetos",
  "nagpra.docs.col.determination": "Determinación",
  "nagpra.docs.col.actions": "Acciones",
  "nagpra.docs.entry_hidden": "Un registro que no se muestra en este sitio",
  "nagpra.docs.entry_remove": "Quitarlo",
  "nagpra.docs.entry_add": "Agregar o cambiar una entrada",
  "nagpra.docs.entry_add_help":
    "Solo registros de este sitio marcados como posiblemente relacionados con NAGPRA, de una categoría que este tipo abarca. Indique el ID del registro; una entrada ya incluida se cambia.",
  "nagpra.docs.field.record_id": "ID del registro",
  "nagpra.docs.field.note": "Nota",
  "nagpra.docs.entry_save": "Guardar la entrada",
  "nagpra.docs.determination.not_made": "Aún sin hacer",
  "nagpra.docs.determination.lineal_descendant": "Se identificó un descendiente en línea directa",
  "nagpra.docs.determination.clearly_identified": "Afiliación cultural claramente identificada",
  "nagpra.docs.determination.reasonably_identified":
    "Afiliación cultural razonablemente identificada",
  "nagpra.docs.determination.none": "No se pudo identificar ninguna",
  "nagpra.docs.extensions": "Prórrogas",
  "nagpra.docs.no_extensions": "No se ha pedido ninguna prórroga.",
  "nagpra.docs.extension_asked": "Se pidió el {day}, antes del plazo del {before}.",
  "nagpra.docs.extension_granted": "Concedida el {day}: el plazo ahora es el {due}.",
  "nagpra.docs.extension_denied": "Denegada el {day}.",
  "nagpra.docs.extension_agreed": "Acordada por escrito por: {parties}",
  "nagpra.docs.extension_decide": "Registrar la decisión",
  "nagpra.docs.extension_grant": "Concedida",
  "nagpra.docs.extension_deny": "Denegada",
  "nagpra.docs.extension_request": "Registrar una prórroga solicitada",
  "nagpra.docs.extension_record": "Registrar la solicitud",
  "nagpra.docs.field.decided_on": "Día en que se decidió",
  "nagpra.docs.field.new_due_on": "Nuevo plazo (si se concede)",
  "nagpra.docs.field.requested_on": "Día en que se pidió",
  "nagpra.docs.field.agreed_by": "Partes consultadas que aceptaron por escrito (una por línea)",
  "nagpra.docs.field.plan": "Plan para terminar",
  "nagpra.docs.field.funding": "Propuesta de financiamiento",
  "nagpra.docs.drafts": "Avisos en borrador",
  "nagpra.docs.drafts_help":
    "Un borrador para editar y copiar en su propio aviso. Oculus no envía ni publica nada; compárelo con la norma.",
  "nagpra.docs.draft_which": "Qué aviso",
  "nagpra.docs.draft_completion": "Aviso de conclusión de inventario",
  "nagpra.docs.draft_repatriation": "Aviso de intención de repatriación",
  "nagpra.docs.field.institution": "Museo o institución",
  "nagpra.docs.field.contact": "Contacto (nombre, dirección, teléfono, correo electrónico)",
  "nagpra.docs.draft_text": "El borrador",
  "nagpra.docs.draft_copy": "Copiar el borrador",
  "nagpra.docs.draft_copied": "Copiado.",
  "nagpra.docs.history": "Historial",
  "nagpra.docs.history_show": "Mostrar el historial",
  "nagpra.consult.parties": "Partes consultadas",
  "nagpra.consult.no_parties": "Todavía no hay partes consultadas.",
  "nagpra.consult.party_hidden": "Una parte fuera de este sitio",
  "nagpra.consult.party_remove": "Quitar",
  "nagpra.consult.party_add": "Agregar una parte consultada",
  "nagpra.consult.party_add_help":
    "Indique el ID del registro de autoridad de una persona, familia u organización de este sitio. Una parte mencionada en una consulta se conserva.",
  "nagpra.consult.party_record_id": "ID del registro de autoridad",
  "nagpra.consult.party_kind": "Tipo",
  "nagpra.consult.party_save": "Agregar la parte",
  "nagpra.consult.kind.indian_tribe": "Tribu indígena",
  "nagpra.consult.kind.native_hawaiian_organization": "Organización nativa hawaiana",
  "nagpra.consult.kind.lineal_descendant": "Descendiente en línea directa",
  "nagpra.consult.title": "Registro de consultas",
  "nagpra.consult.none": "Todavía no se registró ninguna consulta.",
  "nagpra.consult.with": "Con: {parties}",
  "nagpra.consult.present_was": "Presentes: {text}",
  "nagpra.consult.received_was": "Recibido: {day} · comprobante: {proof}",
  "nagpra.consult.answer_due": "Respuesta esperada a más tardar el {day}.",
  "nagpra.consult.answer_overdue": "La respuesta vencía el {day} y sigue pendiente.",
  "nagpra.consult.outcome_is": "Resultado: {outcome}",
  "nagpra.consult.outcome_label": "Resultado",
  "nagpra.consult.outcome_save": "Guardar el resultado",
  "nagpra.consult.outcome.pending": "aún no se conoce",
  "nagpra.consult.outcome.concurrence": "conformidad",
  "nagpra.consult.outcome.disagreement": "desacuerdo",
  "nagpra.consult.outcome.nonresponse": "sin respuesta",
  "nagpra.consult.method.email": "Correo electrónico, con comprobante de recepción",
  "nagpra.consult.method.personal_delivery": "Entrega en persona",
  "nagpra.consult.method.delivery_service": "Servicio de entrega privado",
  "nagpra.consult.method.certified_mail": "Correo certificado",
  "nagpra.consult.method.meeting": "Reunión",
  "nagpra.consult.method.phone": "Llamada telefónica",
  "nagpra.consult.method.video": "Videollamada",
  "nagpra.consult.method.other": "Otro",
  "nagpra.consult.record": "Registrar una consulta",
  "nagpra.consult.held_on": "Día de envío o realización",
  "nagpra.consult.method_label": "Cómo",
  "nagpra.consult.subject": "De qué se trató",
  "nagpra.consult.with_label": "Con qué partes",
  "nagpra.consult.present": "Quiénes estuvieron presentes",
  "nagpra.consult.proof": "Comprobante de recepción",
  "nagpra.consult.received_on": "Día de recepción",
  "nagpra.consult.response_days": "Días dados para responder",
  "nagpra.consult.response_days_help":
    "Se cuentan desde el día del envío; un vencimiento en fin de semana o feriado federal pasa al siguiente día hábil. Déjelo vacío si no se pide respuesta.",
  "nagpra.consult.notes": "Notas",
  "nagpra.consult.record_save": "Registrar la consulta",
  "nagpra.consult.files": "Cartas y archivos",
  "nagpra.consult.no_files": "Todavía no hay cartas ni archivos.",
  "nagpra.consult.file_download": "Descargar {name}",
  "nagpra.consult.file_remove": "Quitar {name}",
  "nagpra.consult.file_add": "Agregar una carta o un archivo",
  "nagpra.consult.file_help":
    "Una carta enviada, su comprobante de recepción, una respuesta o notas de reunión. Se guardan solo para el personal con permisos de NAGPRA, y se analizan en busca de virus antes de que alguien pueda descargarlos.",
  "nagpra.consult.file_uploading": "Subiendo {name}…",
  "nagpra.consult.file_added": "Se agregó {name}.",
  "nagpra.consult.file_not_added": "No se agregó {name}: {reason}",
  "nagpra.consult.file_removed": "Se quitó {name}.",
  "nagpra.req.title": "Solicitudes de repatriación",
  "nagpra.req.help":
    "Las solicitudes escritas sobre las entradas de aquí y lo que pasó con cada una. Los plazos se calculan según 43 CFR 10.9 y 10.10. Esto no es asesoría legal, y Oculus no envía nada.",
  "nagpra.req.none": "Todavía no hay solicitudes.",
  "nagpra.req.needs":
    "Agregue primero las entradas y las partes consultadas: una solicitud menciona ambas.",
  "nagpra.req.open_count":
    "{count, plural, one {# solicitud abierta} other {# solicitudes abiertas}}",
  "nagpra.req.reminder": "Solicitud de repatriación: {text}",
  "nagpra.req.from": "{parties}, recibida el {day}",
  "nagpra.req.counted": "Se cuenta desde el {day} según la norma, porque llegó antes.",
  "nagpra.req.due_between": "Siguiente: {step}, entre el {from} y el {to} ({rule}).",
  "nagpra.req.due_by": "Siguiente: {step}, a más tardar el {to} ({rule}).",
  "nagpra.req.competes":
    "Otra solicitud pide algunos de los mismos objetos: recibida el {day}, en {title}.",
  "nagpra.req.support_was": "Presentado en apoyo: {text}",
  "nagpra.req.sensitive_was": "Se pidió no hacer público: {text}",
  "nagpra.req.status.waiting_notice":
    "En espera de que se publique el aviso de conclusión de inventario.",
  "nagpra.req.status.answer_due": "En espera de su respuesta por escrito.",
  "nagpra.req.status.more_information":
    "No cumple los criterios. Responda de nuevo si llega más información.",
  "nagpra.req.status.possession_asserted": "Rechazada: se invocó un derecho de posesión.",
  "nagpra.req.status.competing": "Solicitudes en competencia: decida entre los solicitantes.",
  "nagpra.req.status.stayed": "La repatriación está suspendida.",
  "nagpra.req.status.notice_due": "Presente el aviso de intención de repatriación.",
  "nagpra.req.status.notice_out": "En espera de que se publique el aviso.",
  "nagpra.req.status.statement_due": "Envíe la declaración de repatriación.",
  "nagpra.req.status.transfer_due":
    "Declaración enviada. Acuerde la transferencia con el solicitante y luego regístrela.",
  "nagpra.req.status.repatriated": "Repatriado.",
  "nagpra.req.status.not_chosen": "Cerrada: se eligió a otro solicitante.",
  "nagpra.req.status.withdrawn": "Retirada.",
  "nagpra.req.step.answer": "Respuesta por escrito",
  "nagpra.req.step.competing_letter":
    "Carta a todos los solicitantes sobre solicitudes en competencia",
  "nagpra.req.step.determination": "Decisión entre solicitudes en competencia",
  "nagpra.req.step.notice_submitted": "Aviso de intención de repatriación presentado",
  "nagpra.req.step.notice_returned": "Aviso devuelto para cambios",
  "nagpra.req.step.notice_published": "Aviso publicado en el Federal Register",
  "nagpra.req.step.notice_of_completion": "Aviso de conclusión de inventario presentado",
  "nagpra.req.step.stay": "Repatriación suspendida",
  "nagpra.req.step.resolution": "Fin de la suspensión",
  "nagpra.req.step.statement": "Declaración de repatriación",
  "nagpra.req.step.transfer": "Transferencia física",
  "nagpra.req.step.withdrawn": "Solicitud retirada",
  "nagpra.req.outcome.meets": "cumple los criterios",
  "nagpra.req.outcome.not_met": "no cumple los criterios; se pidió más información",
  "nagpra.req.outcome.right_of_possession": "rechazada, invocando un derecho de posesión",
  "nagpra.req.outcome.competing": "se recibieron solicitudes en competencia",
  "nagpra.req.outcome.chosen": "este solicitante",
  "nagpra.req.outcome.not_chosen": "otro solicitante",
  "nagpra.req.outcome.undetermined": "no se puede determinar (la repatriación está suspendida)",
  "nagpra.req.outcome.court": "por un tribunal",
  "nagpra.req.outcome.study": "por un estudio científico que el Assistant Secretary aceptó",
  "nagpra.req.outcome.favoured": "resuelta a favor de este solicitante",
  "nagpra.req.outcome.not_favoured": "resuelta a favor de otra persona",
  "nagpra.req.outcome.study_ended": "se completó el estudio",
  "nagpra.req.late": "tarde",
  "nagpra.req.late_was": "Por qué se hizo tarde: {text}",
  "nagpra.req.resolved_was": "Resuelto el {day}",
  "nagpra.req.taken_back": "Anulado el {day}: {text}",
  "nagpra.req.exit_link": "Abrir la salida de objetos",
  "nagpra.req.next": "Registrar lo que pasó después",
  "nagpra.req.step_label": "Qué pasó",
  "nagpra.req.outcome_label": "Cómo resultó",
  "nagpra.req.done_on": "Día en que se envió o se hizo",
  "nagpra.req.resolved_on": "Día en que se resolvió o se completó el estudio",
  "nagpra.req.text": "Detalles",
  "nagpra.req.text_help":
    "Se necesitan cuando se rechaza una solicitud, para una decisión entre solicitantes, y para una suspensión y su fin.",
  "nagpra.req.late_reason": "Por qué se hizo tarde",
  "nagpra.req.late_reason_help": "Solo si se hizo después de su último día.",
  "nagpra.req.step_save": "Registrar este paso",
  "nagpra.req.transfer": "Registrar la transferencia física",
  "nagpra.req.transfer_help":
    "Esto crea una salida de objetos con el motivo Repatriación, que nombra al solicitante y cada objeto pedido. Solo quienes pueden ver registros NAGPRA ven esa salida.",
  "nagpra.req.transfer_on": "Día en que se transfirió",
  "nagpra.req.exit_number": "Número de salida",
  "nagpra.req.authorised_by": "Autorizado por",
  "nagpra.req.method_label": "Cómo salió",
  "nagpra.req.method.none": "Sin registrar",
  "nagpra.req.method.in_person": "En persona",
  "nagpra.req.method.post": "Por correo postal",
  "nagpra.req.method.courier": "Por mensajería",
  "nagpra.req.method.collected": "Recogido",
  "nagpra.req.method.other": "Otro",
  "nagpra.req.transfer_save": "Registrar la transferencia",
  "nagpra.req.take_back": "Anular el último paso",
  "nagpra.req.take_back_reason": "Por qué se anula",
  "nagpra.req.take_back_help":
    "Para un paso registrado por error. Queda en el historial como anulado; la salida de objetos de una transferencia se cancela.",
  "nagpra.req.take_back_save": "Anularlo",
  "nagpra.req.draft": "Borrador para copiar y editar",
  "nagpra.req.draft_none": "Ninguno",
  "nagpra.req.edit": "Cambiar esta solicitud",
  "nagpra.req.record": "Registrar una solicitud",
  "nagpra.req.received_on": "Día en que se recibió la solicitud",
  "nagpra.req.who": "Quién la hace (más de uno es una solicitud conjunta)",
  "nagpra.req.what": "Qué piden",
  "nagpra.req.support": "Información presentada en apoyo",
  "nagpra.req.sensitive": "Qué pidieron no hacer público",
  "nagpra.req.save": "Guardar la solicitud",
  "nagpra.req.notice_not_sent": "Aún no presentado.",
  "nagpra.req.notice_submitted": "Presentado el {day}. En espera de publicación.",
  "nagpra.req.notice_returned": "Devuelto el {day}. Envíelo de nuevo en un plazo de 14 días.",
  "nagpra.req.notice_published":
    "Publicado el {day}. Las solicitudes se pueden responder 30 días después.",
  "nagpra.req.submitted_on": "Día en que se presentó el aviso",
  "nagpra.req.returned_on": "Día en que se devolvió para cambios (vacío una vez reenviado)",
  "nagpra.req.published_on": "Día en que se publicó en el Federal Register",
  "nagpra.req.notice_save": "Guardar las fechas del aviso",
  "position.title": "Posición en un mapa",
  "position.help":
    "El lugar que corresponde a este registro en un mapa. Los mapas públicos muestran solo registros publicados, y usted elige con qué precisión: desdibújelo a un kilómetro aproximadamente si es una tumba, un sitio de hallazgo o una casa particular, o manténgalo fuera de los mapas públicos.",
  "position.none": "Todavía sin posición.",
  "position.now": "En {latitude}, {longitude} ({precision}).",
  "position.latitude": "Latitud (de −90 a 90, como 29.46)",
  "position.longitude": "Longitud (de −180 a 180, como -95.05)",
  "position.latitude_bad": "Escriba una latitud de −90 a 90, como 29.46.",
  "position.longitude_bad": "Escriba una longitud de −180 a 180, como -95.05.",
  "position.precision_label": "En los mapas públicos",
  "position.precision.exact": "se muestra con exactitud",
  "position.precision.blurred": "desdibujado a un kilómetro aproximadamente",
  "position.precision.hidden": "no se muestra",
  "position.pick": "Elegir en un mapa",
  "position.pick_close": "Cerrar el mapa",
  "position.map.loading": "Abriendo el mapa…",
  "position.map.none":
    "Los mapas están desactivados en Configuración del sistema, así que escriba la latitud y la longitud.",
  "position.map.label": "Mapa para elegir la posición",
  "position.map.help":
    "Haga clic o toque el punto. Arrastre para mover el mapa; haga doble clic para acercar. Con el teclado: las flechas lo mueven, + y − cambian el zoom, e Intro elige el punto del centro.",
  "position.map.zoom_in": "Acercar",
  "position.map.zoom_out": "Alejar",
  "position.map.pick_middle": "Elegir el centro del mapa",
  "position.map.picked": "Elegido: {latitude}, {longitude}. Guarde la posición para conservarlo.",
  "position.map.no_pictures":
    "No se cargaron las imágenes del mapa. Vuelva a cargar la página si el proveedor de mapas se acaba de cambiar en Configuración del sistema; aún puede escribir la latitud y la longitud.",
  "position.save": "Guardar la posición",
  "position.saved": "Posición guardada.",
  "position.clear": "Quitar la posición",
  "position.cleared": "Posición quitada.",
  "nagpra.settings.tab": "Herramientas NAGPRA",
  "nagpra.settings.title": "Herramientas NAGPRA",
  "nagpra.settings.help":
    "Marque registros como posiblemente relacionados con NAGPRA, guarde sus instrucciones de manejo y registre los consentimientos de las partes consultantes. La mayoría de las sociedades históricas no tienen objetos así, por lo que las herramientas están desactivadas hasta que las necesite. Para ver y cambiar las marcas se necesita un rol personalizado con los permisos de NAGPRA.",
  "nagpra.settings.on": "Las herramientas NAGPRA están activadas.",
  "nagpra.settings.off": "Las herramientas NAGPRA están desactivadas.",
  "nagpra.settings.marks_stay":
    "Desactivar las herramientas las oculta; un registro marcado sigue sin mostrarse nunca en un sitio público y sigue rechazado para exposiciones y préstamos sin un consentimiento.",
  "nagpra.settings.turn_on": "Activar las herramientas NAGPRA",
  "nagpra.settings.turn_off": "Desactivar las herramientas NAGPRA",
  "nagpra.settings.system_managers":
    "Solo un administrador del sistema activa o desactiva las herramientas NAGPRA.",
  "nagpra.category.human_remains": "Restos humanos",
  "nagpra.category.associated_funerary_object": "Objeto funerario asociado",
  "nagpra.category.unassociated_funerary_object": "Objeto funerario no asociado",
  "nagpra.category.sacred_object": "Objeto sagrado",
  "nagpra.category.cultural_patrimony": "Objeto de patrimonio cultural",
  "nagpra.category.undetermined": "Sin determinar",
  "nagpra.use.exhibition": "exposición",
  "nagpra.use.loan": "préstamo",
  "nagpra.use.access": "acceso",
  "nagpra.use.research": "investigación",
  "nagpra.use.photography": "fotografía",
  "nagpra.record.title": "NAGPRA",
  "nagpra.record.help":
    "Un registro marcado como posiblemente relacionado con NAGPRA nunca es público, y sus exposiciones, préstamos y traslados para investigación o fotografía esperan un consentimiento registrado. Esto no es asesoramiento legal: su personal y las partes consultantes deciden lo que exige la ley.",
  "nagpra.record.handling_title": "Instrucciones de manejo",
  "nagpra.record.not_marked":
    "Este registro no está marcado como posiblemente relacionado con NAGPRA.",
  "nagpra.record.marked": "Marcado como posiblemente relacionado con NAGPRA: {category}.",
  "nagpra.record.handling": "Instrucciones de manejo:",
  "nagpra.record.note": "Nota del personal:",
  "nagpra.record.category": "Categoría",
  "nagpra.record.choose": "Elija una categoría",
  "nagpra.record.mark": "Marcar como posiblemente relacionado con NAGPRA",
  "nagpra.record.save": "Guardar la marca",
  "nagpra.record.unmark": "Quitar la marca",
  "nagpra.record.saved": "Guardado.",
  "nagpra.consent.title": "Consentimientos",
  "nagpra.consent.help":
    "Lo que aceptaron las partes consultantes, registrado tal como lo dieron. Un consentimiento nunca se cambia: retírelo y registre uno nuevo.",
  "nagpra.consent.none":
    "No hay ningún consentimiento registrado, así que todavía no se permite nada.",
  "nagpra.consent.given": "dieron su consentimiento el {day} para {uses}.",
  "nagpra.consent.ends": "Su último día es el {day}.",
  "nagpra.consent.withdrawn": "Retirado: {reason}",
  "nagpra.consent.not_in_force": "No está vigente hoy.",
  "nagpra.consent.in_force": "Vigente hoy para {uses}.",
  "nagpra.consent.withdraw": "Retirar el consentimiento de {parties} (no se puede deshacer)",
  "nagpra.consent.reason": "Por qué se retira",
  "nagpra.record.handling_unreadable": "No se pudieron leer las instrucciones de manejo: {problem}",
  "nagpra.consent.parties": "Partes consultantes que lo dieron (una por línea)",
  "nagpra.consent.given_on": "Día en que se dio",
  "nagpra.consent.uses": "Lo que permite",
  "nagpra.consent.conditions": "Condiciones",
  "nagpra.consent.ends_on": "Último día (déjelo vacío si no hay)",
  "nagpra.consent.record": "Registrar el consentimiento",
  "page_text.asked":
    "{count, plural, =0 {No hay nada que pedir: cada archivo ya se leyó, está en espera o se está revisando.} one {Se pidió # archivo. La tarea en segundo plano lee todo lo que está en espera en {time}.} other {Se pidieron # archivos. La tarea en segundo plano lee todo lo que está en espera en {time}.}}",
  "page_text.button": "Leer el texto de todos los archivos aún no leídos",
  "page_text.every_site": "Todos los sitios",
  "page_text.include_stopped": "Volver a intentar también los archivos que se detuvieron",
  "page_text.lead":
    "Las palabras de las páginas escaneadas y de los PDF se leen automáticamente para que las búsquedas puedan encontrarlas. Un archivo se lee poco después de agregarlo. Los archivos agregados antes de que esto existiera, o cuya lectura se detuvo, esperan hasta que alguien lo pida. Las páginas que una persona ha revisado nunca se cambian.",
  "page_text.not_clean":
    "{count, plural, one {# archivo no se puede leer} other {# archivos no se pueden leer}} hasta que un análisis antivirus confirme que {count, plural, one {está limpio} other {están limpios}}",
  "page_text.not_permitted": "Solo los administradores del sistema pueden ver esto.",
  "page_text.nothing":
    "No hay nada que pedir: cada archivo ya se leyó, está en espera o se detuvo.",
  "page_text.progress": "Avance de la lectura",
  "page_text.read": "{count, plural, one {# archivo leído} other {# archivos leídos}}",
  "page_text.site": "Sitio",
  "page_text.stopped.failed":
    "{count, plural, one {# archivo detenido} other {# archivos detenidos}}: la lectura falló varias veces",
  "page_text.stopped.no_language":
    "{count, plural, one {# archivo detenido} other {# archivos detenidos}}: en este servidor no se puede leer ninguno de los idiomas del sitio",
  "page_text.stopped.timeout":
    "{count, plural, one {# archivo detenido} other {# archivos detenidos}}: la lectura tardó demasiado",
  "page_text.stopped.too_large":
    "{count, plural, one {# archivo detenido} other {# archivos detenidos}}: demasiado grande para leerlo automáticamente",
  "page_text.stopped.unreadable":
    "{count, plural, one {# archivo detenido} other {# archivos detenidos}}: la máquina no pudo {count, plural, one {leerlo} other {leerlos}}",
  "page_text.stopped_files": "Archivos detenidos ({count, number})",
  "page_text.stopped_more": "Solo se muestran los primeros {count, number}.",
  "page_text.time.days": "aproximadamente {count, plural, one {# día} other {# días}}",
  "page_text.time.hours": "aproximadamente {count, plural, one {# hora} other {# horas}}",
  "page_text.time.minutes": "aproximadamente {count, plural, one {# minuto} other {# minutos}}",
  "page_text.title": "Texto de las páginas",
  "page_text.unread": "{count, plural, one {# archivo sin leer} other {# archivos sin leer}}",
  "page_text.waiting":
    "{count, plural, one {# archivo en espera} other {# archivos en espera}}, {time} al ritmo habitual",
  "page_text.waiting_none": "No hay archivos en espera",
  "page_text.why.failed": "la lectura falló varias veces",
  "page_text.why.no_language": "en este servidor no se puede leer ninguno de los idiomas del sitio",
  "page_text.why.timeout": "la lectura tardó demasiado",
  "page_text.why.too_large": "demasiado grande para leerlo automáticamente",
  "page_text.why.unreadable": "la máquina no pudo leerlo",
  "page_text.would":
    "Esto pide {count, plural, one {# archivo} other {# archivos}}. Con lo que está en espera, la tarea en segundo plano necesita {time}. Las páginas agregadas o pedidas de una en una se siguen leyendo primero.",
  "newspaper_import.tab": "Lotes de periódicos",
  "newspaper_import.title": "Importar lotes de periódicos",
  "newspaper_import.lead":
    "Incorpora números de periódicos de lotes NDNP o CCS copiados al servidor: cada periódico como un título, cada número archivado bajo él con sus páginas en orden, y el texto ALTO de cada página guardado como su texto, leído por máquina. Todo entra como borrador. Importar un lote otra vez solo agrega lo que falta.",
  "newspaper_import.loading": "Cargando…",
  "newspaper_import.not_permitted":
    "Solo los administradores del sistema y los de este sitio pueden importar lotes de periódicos.",
  "newspaper_import.not_configured":
    "La importación no está configurada en este servidor. Quien lo administra asigna a OCULUS_NEWSPAPER_DIR una carpeta con espacio para los lotes, copia cada lote en una carpeta propia dentro de la carpeta de la organización allí y reinicia Oculus.",
  "newspaper_import.folder_in_files":
    "No se puede usar la importación: OCULUS_NEWSPAPER_DIR indica una carpeta que está dentro de la carpeta de archivos, o una que la contiene. Quien administra el servidor elige una carpeta aparte, traslada allí los lotes y reinicia Oculus.",
  "newspaper_import.none": "Todavía no se ha copiado ningún lote al servidor.",
  "newspaper_import.languages": "Idiomas del texto",
  "newspaper_import.languages_help": "Códigos de tres letras unidos con +, como eng o eng+spa.",
  "newspaper_import.run": "Importar {batch} a este sitio",
  "newspaper_import.report": "Descargar el informe de {batch}",
  "newspaper_import.reauth": "Para importar un lote de periódicos",
  "newspaper_import.site_required": "Primero elija el sitio al que entran los periódicos.",
  "newspaper_import.job.progress": "Importando {batch}: {done, number} de {total, number} números",
  "newspaper_import.job.stop": "Detener",
  "newspaper_import.job.stopping": "Deteniendo…",
  "newspaper_import.job.done": "{batch}: listo.",
  "newspaper_import.job.stopped": "{batch}: detenido. Vuelva a importarlo para continuar.",
  "newspaper_import.job.failed": "{batch}: se detuvo antes de terminar ({code}).",
  "newspaper_import.job.some_failed":
    "{batch}: listo, pero no se {failed, plural, one {importó # número} other {importaron # números}}. El informe explica por qué.",
  "newspaper_import.job.templates_missing":
    "{batch}: las plantillas de título de periódico y número de periódico todavía no existen. Un administrador del sistema las agrega (o importa primero un lote).",
  "records.tabs.label": "Partes de este registro",
  "records.tabs.details": "Detalles",
  "records.tabs.files": "Archivos",
  "records.tabs.access": "Acceso y derechos",
  "records.tabs.images": "Imágenes",
  "records.tabs.community": "Comunidad",
  "records.tabs.donation": "Donación",
  "records.tabs.workflow": "Flujo de trabajo",
  "records.tabs.history": "Historial",
  "records.tabs.unsaved": "{tab}, cambios sin guardar",
  "records.tabs.text": "Texto",
  "records.text.title": "Texto de las páginas",
  "records.text.files": "Archivos con páginas",
  "records.text.no_files": "Este registro no tiene imágenes de páginas ni PDF.",
  "records.text.read_all": "Leer el texto de todos los archivos de aquí",
  "records.text.read_all.asked":
    "{count, plural, one {# archivo espera} other {# archivos esperan}} a que lo lea la máquina.",
  "records.text.read_all.more":
    "{count, plural, one {# archivo espera} other {# archivos esperan}} a que lo lea la máquina. Faltan {left} por leer: presione otra vez cuando estos se hayan leído.",
  "records.text.read_all.none":
    "Todos los archivos de aquí ya tienen texto o están en espera de lectura.",
  "records.text.state.not_read": "Sin leer",
  "records.text.state.waiting": "En espera",
  "records.text.state.machine": "Leído por máquina",
  "records.text.state.checked": "Revisado",
  "records.text.state.problem": "Problema",
  "admin.uses.title": "Uso de las colecciones",
  "admin.uses.lead":
    "Visitas de investigación, visitas de clases y grupos, fotografía y filmación, manipulación para eventos y pedidos de reproducción en este sitio: el calendario de visitas reservadas y los recuentos anuales para informes de subvenciones.",
  "admin.uses.not_here":
    "Solo quienes pueden ver todo el catálogo de este sitio ven los usos de su colección.",
  "admin.uses.loading": "Cargando…",
  "admin.uses.previous": "Mes anterior",
  "admin.uses.next": "Mes siguiente",
  "admin.uses.this_month": "Este mes",
  "admin.uses.month_nav": "Qué mes",
  "admin.uses.calendar": "Calendario de {month}",
  "admin.uses.none_this_month": "No hay usos de la colección reservados ni registrados en {month}.",
  "admin.uses.list": "Usos en {month}",
  "admin.uses.col.day": "Día",
  "admin.uses.col.kind": "Tipo",
  "admin.uses.col.status": "Estado",
  "admin.uses.col.people": "Personas o grupos",
  "admin.uses.col.objects": "Objetos",
  "admin.uses.col.summary": "Resumen",
  "admin.uses.col.visitors": "Personas",
  "admin.uses.change": "Cambiar",
  "admin.uses.change_one": "Cambiar: {kind} del {day}",
  "admin.uses.record": "Registrar un uso",
  "admin.uses.more": "Hay más usos este mes de los que muestra una página; se listan los primeros.",
  "admin.uses.kind.research_visit": "Visita de investigación",
  "admin.uses.kind.group_visit": "Visita de clase o grupo",
  "admin.uses.kind.photography_filming": "Fotografía o filmación",
  "admin.uses.kind.event_handling": "Manipulación para un evento",
  "admin.uses.kind.reproduction_request": "Pedido de reproducción",
  "admin.uses.status.requested": "Solicitado",
  "admin.uses.status.booked": "Reservado",
  "admin.uses.status.done": "Realizado",
  "admin.uses.status.cancelled": "Cancelado",
  "admin.uses.form.new": "Registrar un uso de la colección",
  "admin.uses.form.change": "Cambiar este uso",
  "admin.uses.form.kind": "Tipo de uso",
  "admin.uses.form.status": "Estado",
  "admin.uses.form.status_help":
    "Un uso que no ocurrió se cancela, nunca se elimina, para que los recuentos anuales sigan siendo correctos.",
  "admin.uses.form.date": "Día (AAAA-MM-DD)",
  "admin.uses.form.summary": "Lo que se pidió o se hizo",
  "admin.uses.form.people": "Personas o grupos",
  "admin.uses.form.people_help": "Sus datos de contacto quedan en sus registros.",
  "admin.uses.form.find_person": "Buscar una persona, familia u organización",
  "admin.uses.form.objects": "Objetos usados o solicitados",
  "admin.uses.form.find_object": "Buscar un objeto",
  "admin.uses.form.visitors": "Cuántas personas participaron",
  "admin.uses.form.rules": "Se aceptaron las reglas de la sala de lectura",
  "admin.uses.form.remove": "Quitar {title}",
  "admin.uses.form.none_people": "Todavía no se ha nombrado a nadie.",
  "admin.uses.form.none_objects": "Todavía no hay objetos.",
  "admin.uses.form.save": "Guardar",
  "admin.uses.form.close": "Cerrar sin guardar",
  "admin.uses.form.saved": "Guardado.",
  "admin.uses.form.stale":
    "Otra persona cambió este uso después de que usted lo abrió. No se sobrescribió nada: ciérrelo y ábralo de nuevo.",
  "admin.uses.form.from_request": "Reservado a partir de una solicitud de investigación.",
  "admin.uses.unseen": "Un registro que usted no puede ver",
  "admin.uses.rules_accepted": "reglas aceptadas",
  "admin.uses.counts": "Recuentos anuales para informes de subvenciones",
  "admin.uses.counts_lead":
    "Solo usos terminados: no se cuentan los reservados ni los cancelados. Personas es la cantidad que participó; los objetos se cuentan una vez al año por cada tipo.",
  "admin.uses.counts.year": "Año",
  "admin.uses.counts.uses": "Usos",
  "admin.uses.counts.people": "Personas",
  "admin.uses.counts.objects": "Objetos distintos",
  "admin.uses.counts.none": "Todavía no hay usos terminados.",
  "admin.uses.download": "Descargar los recuentos en CSV",
  "admin.uses.book.open": "Reservar una visita",
  "admin.uses.book.title": "Reservar una visita de investigación",
  "admin.uses.book.lead":
    "Elija el día y el registro de la persona (en Autoridades); lo que pidió pasa a ser el resumen de la visita. Su correo electrónico y su teléfono quedan en esta solicitud y en su registro.",
  "admin.uses.book.person": "El registro de la persona",
  "admin.uses.book.done": "Reservada como visita de investigación el {day}.",
  "admin.uses.book.already": "Esta solicitud ya es una visita reservada.",
  "admin.uses.book.open_uses": "Abrir Uso de las colecciones",
  "admin.uses.book.save": "Reservar la visita",
  "care.title": "Calendario de cuidados",
  "care.lead":
    "Cuidados que se repiten: engrasar cuero, cambiar gel de sílice, revisar marcos. Solo para el personal.",
  "care.not_here":
    "No puede ver el calendario de cuidados de este sitio: necesita ver todos sus registros.",
  "care.panel": "Cuidados periódicos",
  "care.none_here": "Aquí no hay cuidados periódicos configurados.",
  "care.site": "Qué sitio se encarga",
  "care.add": "Agregar un cuidado periódico",
  "care.saved": "Guardado.",
  "care.for": "Para qué es",
  "care.for.record": "Un objeto o una unidad",
  "care.for.place": "Una caja, un estante o una sala",
  "care.form.what": "Qué se hace",
  "care.form.what_help": "Una línea, por ejemplo: Engrasar el cuero.",
  "care.form.instructions": "Cómo (opcional)",
  "care.form.every": "Cada cuántos meses",
  "care.form.next_due": "Próxima fecha (AAAA-MM-DD)",
  "care.form.who": "Quién lo hace",
  "care.form.save": "Guardar",
  "care.anyone": "Cualquiera",
  "care.yours": "Suyo",
  "care.state.overdue": "Atrasado desde el {when}",
  "care.state.soon": "Vence el {when}",
  "care.state.later": "Próxima fecha: {when}",
  "care.stopped": "Detenido",
  "care.every": "{count, plural, one {cada mes} other {cada # meses}}",
  "care.last_done": "hecho por última vez el {when}",
  "care.reminded": "se avisó al personal el {when}",
  "care.mark_done": "Marcar como hecho",
  "care.mark_done_one": "Marcar como hecho: {what}",
  "care.change": "Cambiar",
  "care.change_one": "Cambiar: {what}",
  "care.stop": "Dejar de hacerlo",
  "care.start_again": "Volver a empezar",
  "care.history": "Veces que se hizo",
  "care.history_one": "Veces que se hizo: {what}",
  "care.never_done": "Todavía no se ha hecho.",
  "care.done_line": "{when}, {who}",
  "care.wrote_check": "se anotó una revisión de estado de conservación",
  "care.wrote_treatment": "se anotó un tratamiento",
  "care.done.on": "Día en que se hizo (AAAA-MM-DD)",
  "care.done.note": "Nota (opcional)",
  "care.done.entry": "Anotar también en el registro",
  "care.done.entry_help":
    "Una revisión de estado de conservación indica cómo lo encontró. Un tratamiento terminado requiere el permiso para publicar el registro.",
  "care.done.save": "Guardar como hecho",
  "care.entry.none": "Nada más",
  "care.entry.good": "Revisión de estado de conservación: bueno",
  "care.entry.fair": "Revisión de estado de conservación: regular",
  "care.entry.needs_conservation": "Revisión de estado de conservación: necesita conservación",
  "care.entry.treatment": "Tratamiento terminado",
  "care.due_now": "Atrasados y próximos a vencer",
  "care.nothing_due": "No vence nada en las próximas dos semanas.",
  "care.later": "Más adelante y detenidos",
  "care.none_later": "No hay nada más configurado.",
  "care.more": "Hay más de lo que una lista puede mostrar: aquí solo están los primeros.",
  "care.due.title":
    "{count, plural, one {# tarea de cuidado pendiente} other {# tareas de cuidado pendientes}}{overdue, plural, =0 {} other {, # con atraso}}",
  "care.due.line": "{what}: {target} ({when})",
  "care.due.link": "Abrir el calendario de cuidados",
  "care.remind.title": "Avisar al personal",
  "care.remind.lead":
    "Envía un correo a la persona que nombra cada tarea, o a todos los que pueden hacerla cuando no nombra a nadie. Cada tarea se avisa de nuevo solo después de una semana.",
  "care.remind.note": "Una nota para el aviso (opcional)",
  "care.remind.send": "Enviar avisos por correo",
  "care.remind.sent":
    "{sent, plural, =0 {No se envió correo a nadie} one {Se envió correo a # persona} other {Se envió correo a # personas}} sobre {reminded, plural, =0 {nada} one {# tarea} other {# tareas}}; {skipped, plural, =0 {no se omitió ninguna} other {se omitieron #}}.",
  "care.remind.no_mail": "No se envió: Oculus no tiene el correo configurado.",
  "care.stale":
    "Otra persona cambió esto después de que usted lo abrió. Ciérrelo, revíselo otra vez y luego cámbielo.",
  "condition.title": "Estado de conservación",
  "condition.fit.fit": "Según la última revisión, se puede trasladar.",
  "condition.fit.unfit":
    "Según la última revisión, no se puede trasladar. Pregunte antes de moverlo.",
  "condition.fit.stale": "La última revisión tiene más de un año: revíselo antes de moverlo.",
  "condition.fit.unchecked":
    "Nunca se revisó su estado de conservación: revíselo antes de moverlo.",
  "condition.needs.hazards": "Peligros",
  "condition.needs.handling": "Manipulación",
  "condition.needs.packing": "Embalaje",
  "condition.needs.storage": "Almacenamiento",
  "condition.needs.display": "Exhibición",
  "condition.needs.change": "Cambiar lo que necesita",
  "condition.needs.history": "{count} versiones guardadas de lo que necesita",
  "condition.next": "Próxima revisión de estado de conservación (AAAA-MM-DD)",
  "condition.next_help":
    "Opcional. Aparece como pendiente dos semanas antes, hasta que se haga una revisión. Luego indique el siguiente día.",
  "condition.planned.none": "No hay ninguna revisión de estado de conservación planificada.",
  "condition.planned.overdue":
    "Hay una revisión de estado de conservación atrasada desde el {when}.",
  "condition.planned.soon": "Hay una revisión de estado de conservación prevista para el {when}.",
  "condition.planned.later": "La próxima revisión de estado de conservación es el {when}.",
  "condition.checks": "Revisiones de estado de conservación",
  "condition.checks_due": "Revisiones de estado de conservación pendientes",
  "condition.checks_later": "Revisiones de estado de conservación planificadas",
  "condition.last_check": "última revisión: {when}",
  "condition.is.good": "Bueno",
  "condition.is.fair": "Regular",
  "condition.is.needs_conservation": "Necesita conservación",
  "condition.reason.routine": "Rutina",
  "condition.reason.entry": "A su llegada",
  "condition.reason.audit": "Auditoría o inventario",
  "condition.reason.loan_out": "Antes de un préstamo concedido",
  "condition.reason.loan_in": "En un préstamo recibido",
  "condition.reason.loan_return": "Al volver de un préstamo",
  "condition.reason.exhibition": "Para una exposición",
  "condition.reason.move": "Para un traslado",
  "condition.reason.conservation": "Para conservación",
  "condition.reason.damage": "Daño",
  "condition.reason.other": "Otro motivo",
  "condition.check.one": "Revisión de estado de conservación",
  "condition.check.add": "Agregar una revisión de estado de conservación",
  "condition.check.on": "Día en que se revisó (AAAA-MM-DD)",
  "condition.check.by": "Quién lo revisó",
  "condition.check.found": "Estado de conservación",
  "condition.check.reason": "Por qué se revisó",
  "condition.check.fit": "Apto para traslado",
  "condition.check.fit_follows": "Según su estado de conservación",
  "condition.check.fit_yes": "Se puede trasladar",
  "condition.check.fit_no": "No se puede trasladar",
  "condition.check.note": "Lo que se encontró (opcional)",
  "condition.check.save": "Guardar la revisión",
  "condition.check.line": "{when}: {condition} · {reason} · {who}",
  "condition.check.loan": "Su préstamo",
  "emergency.title": "Plan de emergencia",
  "emergency.lead":
    "Qué hacer, a quién llamar y qué salvar primero ante un incendio, una inundación o una tormenta. Solo para el personal.",
  "emergency.not_here":
    "No puede ver el plan de emergencia de este sitio: necesita ver todos sus registros.",
  "emergency.none": "Aquí todavía no hay nada escrito.",
  "emergency.change": "Cambiar el plan",
  "emergency.save": "Guardar el plan",
  "emergency.saved_by": "Último cambio del plan: {when}, por {who}.",
  "emergency.download": "Descargar el plan y la lista de salvamento (PDF)",
  "emergency.download_help":
    "Imprímalo para la puerta y guárdelo en su teléfono: en una emergencia puede que no haya red. Descárguelo de nuevo cuando algo cambie.",
  "emergency.steps": "Qué hacer primero",
  "emergency.steps_help": "Un paso en cada línea.",
  "emergency.row": "Fila {n}",
  "emergency.remove_row": "Quitar la fila {n}",
  "emergency.contacts": "A quién llamar",
  "emergency.contacts.name": "Nombre",
  "emergency.contacts.role": "Qué hace",
  "emergency.contacts.phone": "Teléfono",
  "emergency.contacts.note": "Nota",
  "emergency.contacts.add": "Agregar a alguien a quien llamar",
  "emergency.evacuation": "Adónde van los objetos",
  "emergency.evacuation.name": "Lugar",
  "emergency.evacuation.note": "Dirección, llave, a quién preguntar",
  "emergency.evacuation.add": "Agregar un lugar",
  "emergency.risks": "Riesgos",
  "emergency.risks.risk": "Riesgo",
  "emergency.risks.likelihood": "Probabilidad",
  "emergency.risks.effect": "Gravedad",
  "emergency.risks.action": "Qué se hace al respecto",
  "emergency.risks.add": "Agregar un riesgo",
  "emergency.level.low": "Baja",
  "emergency.level.medium": "Media",
  "emergency.level.high": "Alta",
  "emergency.risk_line": "Probabilidad: {likelihood}. Gravedad: {effect}.",
  "emergency.assessed_on": "Día de la última evaluación de riesgos (AAAA-MM-DD)",
  "emergency.assessed": "Última evaluación: {when}",
  "emergency.copies": "Copias guardadas en otro lugar",
  "emergency.copies.name": "Dónde",
  "emergency.copies.note": "Qué contiene y cómo obtenerlo",
  "emergency.copies.add": "Agregar una copia",
  "emergency.salvage": "Qué salvar, por lugar",
  "emergency.salvage_help":
    "Asigne una prioridad de salvamento en la página de un objeto, una caja, un estante o una sala. Los lugares más urgentes aparecen primero.",
  "emergency.salvage_none": "Todavía nada tiene prioridad de salvamento.",
  "emergency.no_place": "Sin lugar registrado",
  "emergency.outside": "(fuera del edificio)",
  "emergency.whole_place": "{priority}: todo lo que contiene.",
  "salvage.title": "En una emergencia",
  "salvage.priority": "Prioridad de salvamento",
  "salvage.none": "Sin prioridad de salvamento",
  "salvage.1": "Salvar primero",
  "salvage.2": "Salvar en segundo lugar",
  "salvage.3": "Salvar en tercer lugar",
  "salvage.note": "Para quien lo cargue (opcional)",
  "salvage.change": "Cambiar la prioridad de salvamento",
  "incidents.title": "Daños y pérdidas",
  "incidents.lead":
    "Lo que se dañó, se perdió o se robó, qué se hizo y a quién se avisó. Solo para el personal.",
  "incidents.not_here":
    "No puede ver los incidentes de este sitio: necesita ver todos sus registros.",
  "incidents.none": "No hay daños ni pérdidas registrados.",
  "incidents.no_such": "No hay ningún incidente así que usted pueda ver aquí.",
  "incidents.back": "Volver a Daños y pérdidas",
  "incidents.add": "Registrar un daño o una pérdida",
  "incidents.change": "Cambiar este incidente",
  "incidents.save": "Guardar el incidente",
  "incidents.line":
    "{kind}, {when} · {status} · {objects, plural, one {# objeto} other {# objetos}}",
  "incidents.untold": "{count, plural, one {# por avisar} other {# por avisar}}",
  "incidents.on_record": "Daños y pérdidas",
  "incidents.unseen": "Un objeto que usted no puede ver",
  "incidents.kind": "Qué es",
  "incidents.kind.damage": "Daño",
  "incidents.kind.loss": "Pérdida",
  "incidents.kind.theft": "Robo",
  "incidents.status": "Abierto o cerrado",
  "incidents.status_help": "Ciérrelo cuando esté resuelto y se haya avisado a todos los de abajo.",
  "incidents.status.open": "Abierto",
  "incidents.status.closed": "Cerrado",
  "incidents.summary": "Qué ocurrió, en una línea",
  "incidents.happened_on": "Día en que ocurrió o se descubrió (AAAA-MM-DD)",
  "incidents.reported_by": "Informado por",
  "incidents.how_found": "Cómo se descubrió",
  "incidents.cause": "Causa",
  "incidents.done": "Qué se hizo",
  "incidents.lessons": "Qué se aprendió",
  "incidents.objects": "Objetos",
  "incidents.find_object": "Buscar un objeto para agregar",
  "incidents.take_off": "Quitar {title}",
  "incidents.outcome": "Qué le pasó",
  "incidents.outcome.damaged": "Dañado",
  "incidents.outcome.destroyed": "Destruido",
  "incidents.outcome.missing": "Desaparecido",
  "incidents.outcome.recovered": "Recuperado",
  "incidents.outcome.unharmed": "Ileso",
  "incidents.object_note": "Nota al respecto (opcional)",
  "incidents.told": "A quién se avisa",
  "incidents.told_help":
    "Propietarios, prestadores, aseguradoras y la policía. Agréguelos ahora, y el día en que se avisó a cada uno cuando se haga.",
  "incidents.told_none": "No hay nadie en la lista.",
  "incidents.told_row": "Persona {n}",
  "incidents.told_remove": "Quitar a la persona {n}",
  "incidents.told.name": "Nombre",
  "incidents.told.as": "Es",
  "incidents.told.on": "Día en que se le avisó (AAAA-MM-DD)",
  "incidents.told.note": "Cómo, quién lo hizo, número de caso o de reclamo",
  "incidents.as.owner": "Propietario",
  "incidents.as.lender": "Prestador",
  "incidents.as.insurer": "Aseguradora",
  "incidents.as.police": "Policía",
  "incidents.as.other": "Otra persona",
  "incidents.add_told": "Agregar a alguien a quien avisar",
  "incidents.add_lender": "Agregar al prestador {lender} (préstamo {number})",
  "incidents.lenders":
    "Está en préstamo a ustedes y el prestador no está en la lista de avisos: {names}.",
  "incidents.not_told": "sin avisar todavía",
  "incidents.was_told": "avisado el {when}",
  "incidents.history": "{count, plural, one {# versión guardada} other {# versiones guardadas}}",
  "incidents.download": "Descargar el incidente (PDF)",
  "incidents.pictures": "Imágenes",
  "incidents.pictures_none": "Su registro no tiene imágenes. Agréguelas primero en su página.",
  "incidents.report.add": "Agregar un informe de estado de conservación",
  "incidents.report.add_one": "Agregar un informe de estado de conservación: {title}",
  "incidents.report.by": "Quién lo revisó (usted, si se deja vacío)",
  "incidents.report.save": "Guardar el informe",
  "incidents.report.line": "Informe de estado de conservación {when}, {who}: {condition}",
  "incidents.report.photos": "Imágenes: {titles}",
  "incidents.police": "Descripción para la policía",
  "incidents.police_one": "Descripción para la policía: {title}",
  "incidents.police_help":
    "Con los encabezados de Object ID, la norma internacional que usa la policía. Parte del registro: agregue lo que falte, sobre todo marcas y daños que ningún otro tenga. Nada de lo que escriba aquí se guarda: descárguelo.",
  "incidents.police_print": "Descargar la descripción (PDF)",
  "incidents.object_id.type": "Tipo de objeto",
  "incidents.object_id.materials": "Materiales y técnicas",
  "incidents.object_id.measurements": "Medidas",
  "incidents.object_id.inscriptions": "Inscripciones y marcas",
  "incidents.object_id.distinguishing": "Rasgos distintivos",
  "incidents.object_id.title": "Título",
  "incidents.object_id.subject": "Materia",
  "incidents.object_id.date": "Fecha o período",
  "incidents.object_id.maker": "Creador",
  "incidents.object_id.description": "Descripción",
  "planning.title": "Planes, revisiones y auditorías",
  "planning.lead":
    "Lo que falta por hacer, lo que la colección debe conservar y si los registros son correctos. Solo para el personal.",
  "planning.parts": "Qué mostrar",
  "planning.tab.plans": "Planes de documentación",
  "planning.tab.reviews": "Revisiones de colecciones",
  "planning.tab.audits": "Auditorías",
  "planning.not_here":
    "No puede ver los planes, revisiones y auditorías de este sitio: necesita ver todos sus registros.",
  "planning.stale":
    "Otra persona cambió esto después de que usted lo abrió. Ciérrelo, revíselo otra vez y luego cámbielo.",
  "planning.saved": "Guardado.",
  "planning.save": "Guardar",
  "planning.change": "Cambiar",
  "planning.change_one": "Cambiar: {what}",
  "planning.note": "Nota (opcional)",
  "planning.nobody": "Nadie todavía",
  "planning.starts": "Primer día (AAAA-MM-DD)",
  "planning.started": "iniciado el {when}",
  "planning.finished": "terminado el {when}",
  "planning.by": "{when}, {who}",
  "planning.deleted": "Un registro eliminado",
  "planning.download": "Descargar como hoja de cálculo (CSV)",
  "planning.csv.title": "Título",
  "planning.csv.record": "ID del registro",
  "planning.csv.note": "Nota",
  "planning.csv.by": "Registrado por",
  "planning.procedure": "Procedimiento",
  "planning.procedure.object_entry": "Entrada de objetos",
  "planning.procedure.acquisition": "Adquisición e ingreso",
  "planning.procedure.location": "Ubicación y traslados",
  "planning.procedure.inventory": "Inventario",
  "planning.procedure.cataloguing": "Catalogación",
  "planning.procedure.object_exit": "Salida de objetos",
  "planning.procedure.loans": "Préstamos",
  "planning.procedure.condition": "Revisión de estado de conservación",
  "planning.procedure.care": "Cuidado de las colecciones",
  "planning.procedure.valuation": "Valoración",
  "planning.procedure.insurance": "Seguro",
  "planning.procedure.rights": "Derechos",
  "planning.procedure.reproduction": "Reproducción",
  "planning.procedure.use": "Uso de las colecciones",
  "planning.procedure.review": "Revisión de colecciones",
  "planning.procedure.audit": "Auditoría",
  "planning.procedure.other": "Otra cosa",
  "planning.backlog": "Pendientes",
  "planning.backlog.lead":
    "{count, plural, =0 {Este sitio todavía no tiene objetos.} one {Contado ahora a partir del # objeto de este sitio.} other {Contado ahora a partir de los # objetos de este sitio.}}",
  "planning.backlog.what": "Qué falta",
  "planning.backlog.count": "Objetos",
  "planning.measure.no_accession":
    "Sin ingreso (se excluyen objetos prestados y recepciones abiertas)",
  "planning.measure.no_place": "Sin lugar de almacenamiento registrado",
  "planning.measure.never_inventoried":
    "Nunca incluido en una comprobación de inventario terminada",
  "planning.measure.no_number": "Sin número de ID",
  "planning.measure.not_published": "Sin publicar",
  "planning.measure.never_checked": "Estado de conservación nunca revisado",
  "planning.measure.no_picture": "Sin imagen ni archivo",
  "planning.measure.never_reviewed": "Nunca incluido en una revisión de colecciones",
  "planning.plan.add": "Agregar un plan de documentación",
  "planning.plan.name": "Nombre del plan",
  "planning.plan.objectives": "Objetivos",
  "planning.plan.objectives_help": "Qué pretende lograr el plan y por qué.",
  "planning.plan.ends": "Último día (opcional)",
  "planning.plan.from": "desde {from}",
  "planning.plan.from_to": "{from} a {to}",
  "planning.plan.closed": "cerrado",
  "planning.plan.close": "Guardar y cerrar el plan",
  "planning.plan.open_again": "Guardar y volver a abrirlo",
  "planning.plan.change": "Cambiar el plan",
  "planning.plan.none": "Todavía no hay ningún plan de documentación.",
  "planning.projects_of": "Proyectos de {plan}",
  "planning.project.add": "Agregar un proyecto",
  "planning.project.none": "Todavía no hay proyectos.",
  "planning.project.name": "Nombre del proyecto",
  "planning.project.measure": "Qué reduce",
  "planning.project.measure_help":
    "Elija uno de los recuentos de arriba para que su avance se lea de los registros.",
  "planning.project.by_hand": "Yo anotaré la cantidad hecha",
  "planning.project.target": "Meta",
  "planning.project.target_help":
    "Con un recuento de arriba, la cifra a la que se quiere bajar (0 para terminar todo). Si no, cuántos hay que hacer.",
  "planning.project.done_count": "Cantidad hecha hasta ahora",
  "planning.project.owner": "Quién se encarga",
  "planning.project.due": "Fecha límite (opcional)",
  "planning.project.state": "En qué punto está",
  "planning.state.planned": "Planificado",
  "planning.state.under_way": "En curso",
  "planning.state.done": "Terminado",
  "planning.state.dropped": "Abandonado",
  "planning.progress.percent": "{percent}%",
  "planning.progress.by_hand": "{done} de {target} hechos",
  "planning.progress.counted": "Quedan {now}, desde {start}, con meta de {target}",
  "planning.due": "vence el {when}",
  "planning.review.lead":
    "Puntúe los objetos con los criterios que elija y recomiende qué hacer con cada uno. No le pasa nada a un registro hasta que alguien actúe.",
  "planning.review.add": "Iniciar una revisión de colecciones",
  "planning.review.none": "Todavía no hay ninguna revisión de colecciones.",
  "planning.review.back": "Todas las revisiones de colecciones",
  "planning.review.name": "Nombre de la revisión",
  "planning.review.method": "Método",
  "planning.review.method_help": "Qué objetos, quién los puntúa y cómo.",
  "planning.review.criteria": "Criterios",
  "planning.review.criteria_help":
    "Uno por línea, cada uno con su puntuación máxima, por ejemplo: Relevancia para nuestra misión = 5",
  "planning.review.recommendations": "Recomendaciones generales",
  "planning.review.recommendation": "Recomendación",
  "planning.review.recommendation_help":
    "Recomendar la baja no la inicia: eso requiere su propia aprobación.",
  "planning.review.counts":
    "{keep} para conservar, {conserve} para tratamiento de conservación, {deaccession} para dar de baja",
  "planning.review.score": "{label} (0 a {max})",
  "planning.review.total": "Total",
  "planning.review.total_of": "{got} de {most}",
  "planning.review.add_result": "Revisar un objeto o una unidad",
  "planning.review.save_result": "Guardar el resultado",
  "planning.review.record": "El objeto o la unidad",
  "planning.review.reviewed_on": "Día de la revisión",
  "planning.review.results": "Resultados",
  "planning.review.no_results": "Todavía no se ha revisado nada.",
  "planning.review.change_or_finish": "Cambiar o terminar la revisión",
  "planning.review.finish": "Guardar y terminar definitivamente",
  "planning.recommend.keep": "Conservar",
  "planning.recommend.conserve": "Tratar para conservación",
  "planning.recommend.deaccession": "Dar de baja",
  "planning.audit.lead":
    "Compare una muestra de registros con la realidad. Nadie revisa su propio trabajo.",
  "planning.audit.add": "Iniciar una auditoría",
  "planning.audit.none": "Todavía no hay ninguna auditoría.",
  "planning.audit.back": "Todas las auditorías",
  "planning.audit.name": "Nombre de la auditoría",
  "planning.audit.area": "Qué se revisa",
  "planning.audit.area_help":
    "Quien haya hecho este trabajo en un registro no puede ser quien lo revise.",
  "planning.area.catalog": "La entrada del catálogo",
  "planning.area.location": "Dónde está",
  "planning.area.accession": "Su ingreso",
  "planning.area.condition": "Su estado de conservación",
  "planning.audit.scope": "Alcance: qué abarca la auditoría y por qué",
  "planning.audit.sample_size": "Cuántos registros elegir al azar",
  "planning.audit.sample_help":
    "De 1 a 500, entre los objetos y unidades de este sitio que tengan algo de este tipo para revisar.",
  "planning.audit.choose": "O elija usted los registros",
  "planning.audit.at_random": "No se eligió ninguno: la muestra se toma al azar.",
  "planning.audit.start": "Iniciar la auditoría",
  "planning.audit.random_of": "{count} elegidos al azar de {from}",
  "planning.audit.chosen": "{count, plural, one {# registro elegido} other {# registros elegidos}}",
  "planning.audit.started_by": "iniciada por {who}",
  "planning.audit.under_way": "en curso",
  "planning.audit.counts":
    "{pending} por revisar, {right} correctos, {discrepancies} erróneos ({open} aún por corregir)",
  "planning.audit.own_work":
    "La auditoría puede terminar cuando se hayan revisado todos los registros. Los registros en los que usted trabajó requieren a otra persona.",
  "planning.audit.sample": "La muestra",
  "planning.audit.outcome": "Resultado",
  "planning.audit.finding": "Qué está mal",
  "planning.audit.findings": "Hallazgos",
  "planning.audit.checked_by": "Revisado por",
  "planning.audit.finish": "Terminar la auditoría",
  "planning.outcome.pending": "Por revisar",
  "planning.outcome.right": "Correcto",
  "planning.outcome.discrepancy": "Erróneo",
  "planning.audit.mark_right": "{what} está bien",
  "planning.audit.mark_wrong": "{what} está mal",
  "planning.audit.undo": "Deshacer la revisión de {what}",
  "planning.audit.undo_short": "Deshacer",
  "planning.audit.mark_fixed": "Marcar como corregido: {what}",
  "planning.audit.mark_fixed_short": "Marcar como corregido",
  "planning.audit.fixed": "Corregido el {when} por {who}.",
  "planning.audit.fixed_on": "Día en que se corrigió",
  "planning.audit.fix_note": "Qué se hizo (opcional)",
  "inventory.csv_owner": "Propietario",
  "inventory.owner.loan": "en préstamo de {name}",
  "inventory.owner.loan_unnamed": "en préstamo a nosotros",
  "inventory.owner.intake": "dejado con nosotros por {name}",
  "inventory.owner.intake_unnamed": "dejado con nosotros, todavía no es nuestro",
  "printing.title": "Imprimir",
  "printing.open": "Imprimir este registro",
  "printing.open_set": "Imprimir este conjunto",
  "printing.layout": "Diseño",
  "printing.layout.sheet": "Hoja completa, una página por registro",
  "printing.layout.card": "Fichas de catálogo de 3 x 5 pulgadas, una por registro",
  "printing.layout.list": "Lista resumida con imágenes pequeñas",
  "printing.staff": "Incluir datos del personal",
  "printing.staff_help":
    "Campos solo para el personal, dónde se guarda y su ingreso. Desmarque para una copia que se vaya a entregar.",
  "printing.too_many":
    "Solo se imprimen los primeros {most} registros de este conjunto. Haga conjuntos más pequeños para imprimir el resto.",
  "printing.download": "Descargar el PDF",
  "printing.making": "Generando el PDF…",
  "report_share.title": "Compartido fuera de Oculus",
  "report_share.lead":
    "Un enlace que muestra un informe a alguien sin cuenta, como un conservador, un prestador o una aseguradora.",
  "report_share.start": "Compartir un informe",
  "report_share.make": "Crear el enlace",
  "report_share.shows":
    "El enlace muestra este único informe con sus fotografías y permite descargarlo en PDF. Nunca muestra costos, valoraciones ni notas del personal. Cualquiera que tenga el enlace puede abrirlo.",
  "report_share.which": "Qué informe",
  "report_share.report": "{kind}, {on}",
  "report_share.kind.condition_check": "Revisión de estado de conservación",
  "report_share.kind.treatment": "Tratamiento",
  "report_share.kind.assessment": "Evaluación",
  "report_share.days": "Días que permanece abierto (1 a 30)",
  "report_share.note": "Para quién es (opcional)",
  "report_share.note_help": "Solo para el personal. El destinatario no lo ve.",
  "report_share.ready": "El enlace está listo. Cópielo ahora: solo se muestra esta vez.",
  "report_share.copy": "Copiar el enlace",
  "report_share.copied": "Copiado",
  "report_share.links": "Enlaces",
  "report_share.open_until": "abierto hasta el {when}",
  "report_share.expired": "venció el {when}",
  "report_share.revoked": "revocado el {when} por {who}",
  "report_share.made": "creado el {when} por {who}",
  "report_share.never_opened": "todavía sin abrir",
  "report_share.opened":
    "{count, plural, one {abierto una vez, {when}} other {abierto # veces, la última {when}}}",
  "report_share.downloaded": "PDF descargado",
  "report_share.revoke": "Revocar el enlace",
  "report_share.revoke_one": "Revocar el enlace: {what}",
  "report_share.revoke_title": "¿Revocar este enlace?",
  "report_share.revoke_help":
    "Deja de funcionar de inmediato y no se puede volver a abrir. Lo que ya vio o descargó el destinatario se queda con él.",
  "report_share.allow_reply": "Puede enviar recomendaciones y fotografías de vuelta",
  "report_share.allow_reply_help":
    "Lo que envíe espera aquí hasta que alguien lo agregue al registro o lo descarte.",
  "report_share.takes_reply": "admite respuestas",
  "report_reply.title": "Respuestas recibidas",
  "report_reply.sent": "enviado el {when}",
  "report_reply.waiting": "esperando que usted lo agregue o lo descarte",
  "report_reply.dismissed": "descartado el {when} por {who}",
  "report_reply.became.condition_check":
    "agregado como revisión de estado de conservación el {when} por {who}",
  "report_reply.became.treatment": "agregado al tratamiento el {when} por {who}",
  "report_reply.became.assessment": "agregado como evaluación el {when} por {who}",
  "report_reply.scanning": "{name}: esperando el análisis antivirus",
  "report_reply.infected": "{name}: se encontró un virus, por eso no se muestra",
  "report_reply.accept": "Agregar al registro",
  "report_reply.accept_one": "Agregar al registro: de {who}",
  "report_reply.accept_title": "¿Agregar esto al registro?",
  "report_reply.accept_help.condition_check":
    "Pasa a ser una nueva revisión de estado de conservación de la persona que la envió.",
  "report_reply.accept_help.treatment":
    "Las recomendaciones se agregan al tratamiento. Si el tratamiento ya está terminado o cancelado, pasan a ser una nueva evaluación.",
  "report_reply.accept_help.assessment":
    "Pasa a ser una nueva evaluación de la persona que la envió.",
  "report_reply.accept_photos":
    "{count, plural, one {La fotografía pasa a ser una imagen en borrador de este registro.} other {Las # fotografías pasan a ser imágenes en borrador de este registro.}}",
  "report_reply.condition": "El estado de conservación que describe",
  "report_reply.condition.good": "Bueno",
  "report_reply.condition.fair": "Regular",
  "report_reply.condition.needs_conservation": "Necesita conservación",
  "report_reply.dismiss": "Descartar",
  "report_reply.dismiss_one": "Descartar: de {who}",
  "report_reply.dismiss_title": "¿Descartar esta respuesta?",
  "report_reply.dismiss_help":
    "No se agrega nada al registro. El texto sigue listado aquí; las fotografías se quitan.",
  "rights.title": "Derechos y licencias",
  "rights.lead":
    "Quién tiene derechos sobre sus cosas, los permisos que le dieron y las licencias que usted dio. Solo para el personal: esto no cambia la declaración de derechos que ven los visitantes en un registro.",
  "rights.not_here":
    "No puede ver los registros de derechos de este sitio: necesita ver todos sus registros.",
  "rights.none": "No hay derechos registrados.",
  "rights.none_here": "No hay ningún derecho, permiso ni licencia registrados para esto.",
  "rights.none_now": "No hay nada más vigente ni solicitado.",
  "rights.no_such": "No hay ningún registro de derechos así que usted pueda ver aquí.",
  "rights.back": "Volver a Derechos y licencias",
  "rights.add": "Registrar un derecho o una licencia",
  "rights.change": "Cambiar este registro de derechos",
  "rights.save": "Guardar el registro de derechos",
  "rights.unseen": "Un registro que usted no puede ver",
  "rights.name": "{kind}: {party}",
  "rights.count": "{count, plural, one {# registro} other {# registros}}",
  "rights.until": "hasta el {when}",
  "rights.show": "Mostrar",
  "rights.show.all": "Todos",
  "rights.due": "Por terminar o terminados",
  "rights.now": "Vigentes o solicitados",
  "rights.closed": "Rechazados o terminados",
  "rights.kind": "Qué es",
  "rights.kind.right": "Derecho que alguien tiene",
  "rights.kind.received": "Permiso que le dieron",
  "rights.kind.granted": "Licencia que usted dio",
  "rights.type": "Tipo de derecho",
  "rights.type.copyright": "Derechos de autor",
  "rights.type.moral": "Derechos morales",
  "rights.type.performance": "Derechos de intérprete",
  "rights.type.recording": "Grabación sonora o emisión",
  "rights.type.database": "Derecho sobre bases de datos",
  "rights.type.design": "Derecho de diseño",
  "rights.type.trademark": "Marca registrada",
  "rights.type.publicity": "Privacidad o imagen de una persona que aparece",
  "rights.type.cultural": "Derechos comunitarios o culturales",
  "rights.type.other": "Otro derecho",
  "rights.holder": "Quién lo tiene",
  "rights.holder.known": "Conocido",
  "rights.holder.unknown": "Aún no se conoce",
  "rights.holder.not_found": "Se buscó y no se encontró",
  "rights.party.right": "Nombre del titular",
  "rights.party.received": "Quién da el permiso",
  "rights.party.granted": "Para quién es la licencia",
  "rights.party_record": "Su registro, si tiene uno",
  "rights.party_open": "Abrir el registro de {title}",
  "rights.searches": "Búsquedas del titular",
  "rights.searches_help":
    "Anote dónde buscó, a quién preguntó y qué resultó. Para indicar que no se encontró al titular, registre al menos una búsqueda.",
  "rights.search_row": "Búsqueda {n}",
  "rights.search_add": "Agregar una búsqueda",
  "rights.search_remove": "Quitar la búsqueda {n}",
  "rights.search.on": "Día de la búsqueda (AAAA-MM-DD)",
  "rights.search.where": "Dónde buscó o a quién preguntó",
  "rights.search.result": "Qué resultó",
  "rights.objects": "Registros a los que se refiere",
  "rights.find_object": "Buscar un registro para agregar",
  "rights.take_off": "Quitar {title}",
  "rights.starts_on": "Primer día (AAAA-MM-DD, opcional)",
  "rights.ends_on": "Último día (AAAA-MM-DD, opcional)",
  "rights.ends_on_help": "Omítalo si no tiene fin establecido.",
  "rights.starts": "Primer día",
  "rights.ends": "Último día",
  "rights.no_end": "Sin fin establecido",
  "rights.remind_days": "Mostrar como por terminar tantos días antes",
  "rights.territory": "Dónde rige",
  "rights.territory_help": "Omítalo para todas partes.",
  "rights.everywhere": "En todas partes",
  "rights.covers.right": "Qué abarca el derecho",
  "rights.covers.received": "Qué puede hacer usted",
  "rights.covers.granted": "Qué puede hacer la otra parte",
  "rights.terms": "Términos",
  "rights.credit": "Línea de crédito que pide",
  "rights.reference": "Número de contrato, carta o licencia",
  "rights.fee": "Tarifa",
  "rights.currency": "Moneda (tres letras, como USD)",
  "rights.fee_paid_on": "Día en que se pagó (AAAA-MM-DD)",
  "rights.fee_paid": "pagado el {when}",
  "rights.fee_not_paid": "sin pagar todavía",
  "rights.note": "Nota",
  "rights.status": "En qué estado está",
  "rights.status.asked": "Solicitado",
  "rights.status.active": "Vigente",
  "rights.status.refused": "Rechazado",
  "rights.status.ended": "Terminado",
  "rights.state.in_force": "Vigente",
  "rights.state.not_started": "Aún no comienza",
  "rights.state.ending": "Termina el {when}",
  "rights.state.expired": "Terminó el {when}",
  "rights.act.ending":
    "Termina pronto. Renuévelo cambiando su último día, o márquelo como terminado cuando acabe.",
  "rights.act.expired":
    "Su último día ya pasó. Renuévelo cambiando su último día, o márquelo como terminado.",
  "rights.remind.lead":
    "Envía un correo a todos los que pueden cambiar los registros de este sitio. Cada uno se avisa de nuevo solo después de una semana.",
  "rights.remind.sent":
    "{sent, plural, =0 {No se envió correo a nadie} one {Se envió correo a # persona} other {Se envió correo a # personas}} sobre {reminded, plural, =0 {nada} one {# registro de derechos} other {# registros de derechos}}; {skipped, plural, =0 {no se omitió ninguno} other {se omitieron #}}.",
  "rights.history": "{count, plural, one {# versión guardada} other {# versiones guardadas}}",
  "rights.due.title":
    "{count, plural, one {# derecho o licencia} other {# derechos o licencias}} por terminar o terminados.",
  "rights.due.link": "Abrir Derechos y licencias",
  "copies.title": "Solicitudes de copias",
  "copies.lead":
    "Quién pidió imágenes o copias de sus cosas, qué se respondió, cuánto costó y qué se envió. Solo para el personal.",
  "copies.not_here":
    "No puede ver las solicitudes de copias de este sitio: necesita ver todos sus registros.",
  "copies.no_such": "No hay ninguna solicitud así que usted pueda ver aquí.",
  "copies.none_open": "No hay ninguna solicitud en espera.",
  "copies.back": "Volver a Solicitudes de copias",
  "copies.add": "Registrar una solicitud",
  "copies.change": "Cambiar esta solicitud",
  "copies.save": "Guardar la solicitud",
  "copies.cancel": "Cancelar la solicitud",
  "copies.ask_again": "Volver a abrirla",
  "copies.one": "Solicitud de {requester}",
  "copies.unseen": "Algo que usted no puede ver",
  "copies.open": "En espera de respuesta, copias o pago",
  "copies.done": "Terminadas",
  "copies.count": "{count, plural, one {# registro} other {# registros}}",
  "copies.asked": "pedida el {when}",
  "copies.by": "se necesita para el {when}",
  "copies.late": "atrasada: se necesitaba para el {when}",
  "copies.unpaid": "tarifa sin pagar todavía",
  "copies.waits": "Espera que la apruebe alguien que pueda publicar los registros de este sitio.",
  "copies.status.asked": "Pedida",
  "copies.status.approved": "Aprobada",
  "copies.status.refused": "Rechazada",
  "copies.status.delivered": "Entregada",
  "copies.status.cancelled": "Cancelada",
  "copies.requester": "Quién la pidió",
  "copies.requester_record": "Su registro, si tiene uno",
  "copies.requester_open": "Abrir el registro de {title}, donde están sus datos de contacto",
  "copies.asked_on": "Día en que la pidió (AAAA-MM-DD)",
  "copies.asked_label": "Pedida el",
  "copies.needed_by": "Se necesita para (AAAA-MM-DD, opcional)",
  "copies.needed_label": "Se necesita para",
  "copies.purpose": "Para qué es",
  "copies.purpose.private_study": "Estudio privado",
  "copies.purpose.education": "Enseñanza",
  "copies.purpose.publication": "Un libro, artículo u otra publicación",
  "copies.purpose.exhibition": "Una exposición",
  "copies.purpose.broadcast": "Cine o radiodifusión",
  "copies.purpose.website": "Un sitio web",
  "copies.purpose.commercial": "Algo para la venta",
  "copies.purpose.in_house": "Uso propio",
  "copies.purpose.other": "Otra cosa",
  "copies.details": "Más información: el título, la editorial, cuántos se producirán",
  "copies.items": "Qué se pide",
  "copies.what": "Qué parte y cómo: el anverso, la página 3, un escaneo de 300 ppp",
  "copies.find_item": "Buscar un registro para agregar",
  "copies.take_off": "Quitar {title}",
  "copies.no_rights":
    "No hay derechos registrados para estos. Verifique quién los tiene antes de aprobar.",
  "copies.fee": "Tarifa",
  "copies.currency": "Moneda (tres letras, como USD)",
  "copies.fee_paid_on": "Día en que se pagó la tarifa (AAAA-MM-DD)",
  "copies.license": "Licencia otorgada para esto",
  "copies.license_help": "Registre primero la licencia en Derechos y licencias.",
  "copies.license_none": "Ninguna",
  "copies.license_open": "Abrir la licencia otorgada para esto",
  "copies.credit": "Línea de crédito que se debe usar",
  "copies.note": "Nota",
  "copies.answer": "Responderla",
  "copies.decision": "Condiciones, o por qué se rechaza",
  "copies.decision_help": "Un rechazo necesita su motivo.",
  "copies.decided_on": "Día de la respuesta (AAAA-MM-DD)",
  "copies.approve": "Aprobar",
  "copies.refuse": "Rechazar",
  "copies.approved_label": "Aprobada",
  "copies.refused_label": "Rechazada",
  "copies.deliver": "Enviar las copias",
  "copies.files": "Sus archivos digitales de estos registros que se enviaron",
  "copies.reference_of": "Número de referencia de la copia de {title} (opcional)",
  "copies.others": "Copias hechas para esta solicitud, un número de referencia por línea",
  "copies.others_help": "Para impresiones y archivos que no guarda aquí.",
  "copies.how": "Cómo se enviaron",
  "copies.delivered_on": "Día en que se enviaron (AAAA-MM-DD)",
  "copies.mark_delivered": "Marcar como entregada",
  "copies.delivered": "Lo que se envió",
  "copy.title": "Cómo se hizo esta copia",
  "copy.none": "No se indica quién hizo esta copia ni cuándo.",
  "copy.change": "Cambiar cómo se hizo esta copia",
  "copy.save": "Guardar",
  "copy.maker": "Hecha por",
  "copy.maker_record": "Su registro, si tiene uno",
  "copy.captured": "Hecha el",
  "copy.captured_on": "Día en que se escaneó o fotografió (AAAA-MM-DD)",
  "copy.method": "Cómo se hizo",
  "copy.method.none": "No se indica",
  "copy.method.scan": "Escaneo",
  "copy.method.photograph": "Fotografía",
  "copy.method.photocopy": "Fotocopia",
  "copy.method.microfilm": "Microfilm",
  "copy.method.audio": "Transferencia de audio",
  "copy.method.video": "Transferencia de video o película",
  "copy.method.three_d": "Escaneo o modelo 3D",
  "copy.method.replica": "Réplica",
  "copy.method.other": "Otra forma",
  "copy.reference": "Su propio número de referencia",
  "copy.rights_holder": "Quién tiene derechos sobre la copia en sí",
  "copy.rights_note": "Sobre esos derechos",
  "copy.note": "Equipo, ajustes y cualquier otra cosa",
  "signing.title": "Firmas",
  "signing.none.intake": "Quien dejó estas cosas no ha firmado por ellas.",
  "signing.none.exit": "Quien recibe estas cosas no ha firmado por ellas.",
  "signing.sign.intake": "Firmar por lo que se dejó",
  "signing.sign.exit": "Firmar por lo que se recibió",
  "signing.save_first":
    "Primero guarde los cambios de arriba. Luego entregue esta pantalla: la otra persona lee y firma.",
  "signing.terms": "Términos",
  "signing.terms_accepted": "Los términos que aceptó",
  "signing.no_terms":
    "Este sitio todavía no tiene términos. Escríbalos debajo de la lista de recepciones.",
  "signing.agree.intake": "Al firmar, usted confirma que dejó lo que se indica arriba.",
  "signing.agree.exit": "Al firmar, usted confirma que recibió lo que se indica arriba.",
  "signing.agree.terms":
    "Al firmar, usted confirma que dejó lo que se indica arriba y acepta estos términos.",
  "signing.name": "Nombre de quien firma",
  "signing.draw": "Firme en el recuadro con el dedo, un lápiz óptico o el ratón.",
  "signing.pad": "Recuadro de firma",
  "signing.clear": "Borrar",
  "signing.type_instead": "Mejor escribir mi nombre",
  "signing.draw_instead": "Mejor dibujar mi firma",
  "signing.type_name": "Su nombre, como firma",
  "signing.typed": "Firmado al escribir: {name}",
  "signing.image": "Firma de {name}",
  "signing.needed": "Firme en el recuadro o escriba su nombre.",
  "signing.save": "Guardar la firma",
  "signing.line": "Firmado por {name} el {when}",
  "signing.taken_by": "con {name}",
  "signing.changed": "Se modificó después de la firma. Pida que vuelvan a firmar.",
  "entry_terms.title": "Lo que las personas aceptan al dejar cosas",
  "entry_terms.none":
    "Todavía nada. Escriba de qué se hace responsable, qué queda a riesgo del propietario y qué ocurre el día de la devolución.",
  "entry_terms.write": "Redactar las condiciones",
  "entry_terms.change": "Cambiar las condiciones",
  "entry_terms.text": "Condiciones",
  "entry_terms.help":
    "Oculus ofrece un texto de partida. No es asesoramiento legal: pida primero que lo lea alguien que pueda asesorarle. Un cambio vale para la próxima firma; las anteriores conservan lo que se aceptó.",
  "entry_terms.save": "Guardar las condiciones",
  "returns.title": "Por devolver",
  "returns.count":
    "{count, plural, one {Hay # cosa dejada con ustedes o enviada fuera pendiente de devolución.} other {Hay # cosas dejadas con ustedes o enviadas fuera pendientes de devolución.}}",
  "returns.open.intake": "Abrir Recepciones",
  "returns.open.exit": "Abrir Salidas",
  "returns.state.overdue": "Debía devolverse desde {when}",
  "returns.state.soon": "Debe devolverse el {when}",
  "returns.remind.lead":
    "Envía un correo a todos los que pueden cambiar estos elementos. Sobre cada uno, de nuevo solo después de una semana. No se le envía correo al propietario.",
  "returns.remind.sent":
    "{sent, plural, =0 {No se envió correo a nadie} one {Se envió correo a # persona} other {Se envió correo a # personas}} sobre {reminded, plural, =0 {nada} one {# devolución} other {# devoluciones}}; {skipped, plural, =0 {ninguna omitida} one {# omitida} other {# omitidas}}.",
  "notifications.title": "Notificaciones",
  "notifications.bell":
    "Notificaciones, {count, plural, =0 {ninguna sin leer} one {# sin leer} other {# sin leer}}",
  "notifications.none": "Nada requiere su atención por ahora.",
  "notifications.new": "Sin leer:",
  "notifications.urgent": "Urgente",
  "notifications.mark_all_read": "Marcar todo como leído",
  "notifications.close": "Cerrar",
  "notifications.clear": "Descartar",
  "notifications.clear_one": "Descartar: {what}",
  "notifications.clear_group": "Descartar grupo",
  "notifications.clear_group_named": "Descartar grupo: {group}",
  "notifications.restore": "Recuperar",
  "notifications.restore_one": "Recuperar: {what}",
  "notifications.snooze": "Posponer",
  "notifications.snooze_one": "Posponer: {what}",
  "notifications.snooze_until": "Posponer hasta",
  "notifications.snooze.later_today": "Más tarde hoy",
  "notifications.snooze.tomorrow": "Mañana",
  "notifications.snooze.next_week": "La próxima semana",
  "notifications.snooze.pick": "Elegir una fecha",
  "notifications.snooze.set": "Posponer",
  "notifications.snooze.not_a_day": "Elija un día posterior a hoy, dentro de un año.",
  "notifications.snoozed_until": "Pospuesta hasta {when}",
  "notifications.cleared": "Descartadas",
  "notifications.undo": "Deshacer",
  "notifications.undone": "Se dejó como estaba.",
  "notifications.done.read":
    "{count, plural, one {Marcada como leída.} other {# marcadas como leídas.}}",
  "notifications.done.unread":
    "{count, plural, one {Marcada como no leída.} other {# marcadas como no leídas.}}",
  "notifications.done.clear": "{count, plural, one {Descartada.} other {# descartadas.}}",
  "notifications.done.restore": "{count, plural, one {Recuperada.} other {# recuperadas.}}",
  "notifications.done.snooze": "{count, plural, one {Pospuesta.} other {# pospuestas.}}",
  "notifications.more_in_group": "{count, plural, one {# más} other {# más}} en este grupo.",
  "notifications.view_all": "Ver todas",
  "notifications.lead":
    "Lo que requiere su atención y lo que pasó con su trabajo, en todos los sitios que usa. Posponer o descartar una solo cambia su propia lista.",
  "notifications.filter": "Filtrar notificaciones",
  "notifications.show": "Mostrar",
  "notifications.view.now": "Ahora en la campana",
  "notifications.view.unread": "Sin leer",
  "notifications.view.snoozed": "Pospuestas",
  "notifications.view.cleared": "Descartadas",
  "notifications.group": "Grupo",
  "notifications.every_group": "Todos los grupos",
  "notifications.site": "Sitio",
  "notifications.every_site": "Todos los sitios",
  "notifications.search": "Buscar",
  "notifications.select": "Seleccionar: {what}",
  "notifications.select_all": "Seleccionar todo lo que se muestra",
  "notifications.selected":
    "{count, plural, =0 {Ninguna seleccionada} one {# seleccionada} other {# seleccionadas}}",
  "notifications.mark_read": "Marcar como leídas",
  "notifications.urgent_stay":
    "Las urgentes se pueden posponer, pero permanecen hasta que se resuelvan.",
  "notifications.none_match": "Ninguna notificación coincide.",
  "notifications.show_more": "Mostrar más (quedan {count})",
  "notifications.home": "Volver a sus sitios",
  "notifications.choices": "Lo que muestra su campana",
  "notifications.choices_help":
    "Desactive los grupos que no quiera. Las urgentes siempre se muestran, y esto no cambia nada para los demás.",
  "notifications.choices_saved": "Guardado.",
  "notifications.missing":
    "No se pudieron leer estos grupos en este momento, así que pueden faltar algunas: {groups}. Intente de nuevo en unos minutos.",
  "notifications.group.review": "Requieren su revisión",
  "notifications.group.due": "Por vencer y vencidas",
  "notifications.group.work": "Su trabajo",
  "notifications.group.system": "Sistema",
  "notifications.group.security": "Seguridad",
  "notifications.banner": "Urgente",
  "notifications.look": "Verlo",
  "notifications.look_at": "Verlo: {what}",
  "notifications.snooze_tomorrow": "Posponer hasta mañana",
  "notifications.snooze_tomorrow_one": "Posponer hasta mañana: {what}",
  "notifications.kind.records_to_review":
    "{count, plural, one {# registro está} other {#{more, select, yes {+} other {}} registros están}} en espera de revisión",
  "notifications.kind.changes_to_review":
    "{count, plural, one {# cambio de un registro publicado está} other {#{more, select, yes {+} other {}} cambios de registros publicados están}} en espera de aprobación",
  "notifications.kind.public_submissions":
    "{count, plural, one {# mensaje nuevo} other {# mensajes nuevos}} de los formularios del sitio público",
  "notifications.kind.item_messages":
    "{count, plural, one {# mensaje nuevo sobre un objeto} other {# mensajes nuevos sobre objetos}}{detail, select, urgent {, sobre algo perjudicial o privado: revíselo pronto} other {}}",
  "notifications.kind.transcriptions_to_check":
    "{count, plural, one {# página transcrita por un voluntario está} other {# páginas transcritas por voluntarios están}} en espera de comprobación",
  "notifications.kind.community_records_waiting":
    "{count, plural, one {# registro de la comunidad está} other {# registros de la comunidad están}} en espera de revisión",
  "notifications.kind.deeds_to_check":
    "{count, plural, one {# formulario de donación firmado está} other {# formularios de donación firmados están}} en espera de comprobación",
  "notifications.kind.loan_overdue": "El préstamo {name} está vencido: debía devolverse el {on}",
  "notifications.kind.condition_checks_due":
    "{count, plural, one {# revisión de estado de conservación} other {# revisiones de estado de conservación}} {detail, select, late {por vencer o ya con retraso} other {por vencer pronto}}",
  "notifications.kind.care_due":
    "{count, plural, one {# tarea de cuidado} other {# tareas de cuidado}} {detail, select, late {por vencer o ya con retraso} other {por vencer pronto}}",
  "notifications.kind.storage_overdue":
    "{count, plural, one {# objeto no ha} other {# objetos no han}} vuelto al almacenamiento en la fecha fijada",
  "notifications.kind.policy_ending": "Una póliza de seguro termina el {on}",
  "notifications.kind.inventory_open": "La comprobación de inventario «{name}» sigue abierta",
  "notifications.kind.records_missing":
    "{count, plural, one {Falta # objeto} other {Faltan # objetos}} tras una comprobación de inventario",
  "notifications.kind.memberships_ending":
    "{count, plural, one {# membresía termina} other {# membresías terminan}} en los próximos 30 días",
  "notifications.kind.nagpra_due":
    "{detail, select, summary {Un resumen NAGPRA vence el {on}} summary_late {Un resumen NAGPRA está vencido: vencía el {on}} inventory {Un inventario NAGPRA vence el {on}} inventory_late {Un inventario NAGPRA está vencido: vencía el {on}} notice {Un aviso NAGPRA vence el {on}} notice_late {Un aviso NAGPRA está vencido: vencía el {on}} request_late {Un paso de una solicitud NAGPRA está vencido: vencía el {on}} other {Un paso de una solicitud NAGPRA vence el {on}}}",
  "notifications.kind.record_sent_back":
    "{named, select, yes {«{name}» se le devolvió} other {Un registro suyo se le devolvió}} para que lo termine",
  "notifications.kind.records_published":
    "{named, select, yes {Se publicó «{name}», que usted envió a revisión} other {{count, plural, one {Se publicó un registro que usted envió a revisión} other {Se publicaron # registros que usted envió a revisión}}}}",
  "notifications.kind.changes_approved":
    "{named, select, yes {Se aprobó su cambio de «{name}»} other {{count, plural, one {Se aprobó un cambio suyo} other {Se aprobaron # cambios suyos}}}}",
  "notifications.kind.change_turned_down":
    "Su cambio de {named, select, yes {«{name}»} other {un registro}} {detail, select, closed {se cerró porque el registro cambió entretanto} other {se rechazó}}",
  "notifications.kind.import_finished":
    "{detail, select, ead {Terminó la importación de su instrumento de descripción: {count, plural, one {# registro creado} other {# registros creados}}} omeka {Terminó su importación de Omeka} other {Terminó su importación de periódicos}}",
  "notifications.kind.import_failed":
    "{detail, select, ead {Falló la importación de su instrumento de descripción y no se creó nada} omeka {Su importación de Omeka no terminó} other {Su importación de periódicos no terminó}}",
  "notifications.kind.export_ready": "El paquete de archivos que pidió está listo para descargar",
  "notifications.kind.export_failed": "No se pudo crear el paquete de archivos que pidió",
  "notifications.kind.text_read":
    "El texto que pidió leer está listo{named, select, yes {: «{name}»} other {{count, plural, one {} other {, de # archivos}}}}",
  "notifications.kind.text_not_read":
    "No se pudo leer el texto de {count, plural, one {un archivo} other {# archivos}} que pidió",
  "notifications.kind.backup_failed":
    "{detail, select, missed {La última copia de seguridad programada no se ejecutó} other {La última copia de seguridad falló}}. Hasta que una funcione, los registros nuevos no tienen una copia reciente.",
  "notifications.kind.update_job_stopped":
    "{detail, select, never_run {La tarea de actualización nunca se ha ejecutado} unreadable {No se puede leer el estado de la tarea de actualización} other {La tarea de actualización se detuvo}}, así que este sitio no se actualiza solo.",
  "notifications.kind.files_failed_check":
    "{count, plural, one {# copia de un archivo guardado no superó} other {# copias de archivos guardados no superaron}} su comprobación",
  "notifications.kind.update_available": "Oculus {name} está disponible",
  "notifications.kind.update_waiting":
    "Una actualización con cambios en la base de datos espera que usted la instale",
  "notifications.kind.update_failed":
    "La actualización a {name} no terminó; el sitio sigue en su versión",
  "notifications.kind.update_installed": "Oculus se actualizó a {name}",
  "notifications.kind.sync_trouble":
    "{detail, select, conflicts {El enlace de sincronización «{name}» tiene {count, plural, one {# registro cambiado} other {# registros cambiados}} en ambos lados} other {El enlace de sincronización «{name}» falló en su última ejecución}}",
  "notifications.kind.problems_open":
    "Oculus encontró {count, plural, one {# problema} other {# problemas}} en sí mismo",
  "notifications.kind.setup_unfinished":
    "La configuración de su sistema aún no está terminada: revise mi configuración",
  "admin.root.api.something_went_wrong_try_again": "Algo salió mal. Intente de nuevo.",
  "admin.root.api.oculus_couldn_t_be_reached_check":
    "No se pudo conectar con Oculus. Revise la conexión e intente de nuevo.",
  "admin.root.api.too_many_tries_from_here_in":
    "Demasiados intentos desde aquí en poco tiempo. Espere un minuto e intente de nuevo.",
  "admin.root.api.too_many_tries_wait_seconds_and":
    "Demasiados intentos. Espere {seconds} e intente de nuevo.",
  "admin.root.api.too_many_tries_wait_a_little":
    "Demasiados intentos. Espere un poco e intente de nuevo.",
  "admin.root.api.oculus_is_busy_just_now_try":
    "Oculus está ocupado en este momento. Intente de nuevo en un momento.",
  "admin.root.api.your_sign_in_has_ended_sign": "Su sesión terminó. Inicie sesión de nuevo.",
  "admin.root.api.for_safety_this_needs_a_fresh":
    "Por seguridad, esto requiere un inicio de sesión reciente. Cierre sesión, vuelva a iniciarla e inténtelo de inmediato.",
  "admin.root.api.enter_your_password_again_in_the":
    "Vuelva a escribir su contraseña en el recuadro de arriba y elija Guardar otra vez.",
  "admin.root.api.this_page_is_out_of_date":
    "Esta página está desactualizada. Vuelva a cargarla e intente de nuevo.",
  "admin.root.api.seconds_seconds": "{seconds} segundos",
  "admin.root.api.about_n_minutes":
    "{minutes, plural, one {alrededor de un minuto} other {alrededor de # minutos}}",
  "admin.nagpra.nagpra_requests.43_cfr_rule": "43 CFR {rule}",
  "batch.not_reached": "No se alcanzó (a la llamada se le acabó el tiempo)",
  "preservation.formats.tab": "Formatos de archivo",
  "preservation.formats.title": "Formatos de archivo",
  "preservation.formats.lead":
    "El formato de cada archivo guardado, identificado en segundo plano a partir de sus bytes, con su identificador PRONOM cuando lo tiene. Un formato en riesgo es uno que conviene vigilar: más adelante puede necesitar una copia de preservación en un formato abierto. Estas son herramientas para avanzar hacia los niveles 2 a 3 de NDSA (v2.1); no certifican nada.",
  "preservation.formats.not_permitted":
    "Solo los administradores del sistema pueden ver los formatos de archivo.",
  "preservation.formats.unreadable": "No se pudieron leer los formatos de archivo: {problem}",
  "preservation.formats.waiting":
    "{count, plural, =0 {Se identificaron todos los archivos guardados.} one {# archivo guardado aún no está identificado: la tarea en segundo plano lo lee pronto, después de su análisis antivirus si el análisis está activado.} other {# archivos guardados aún no están identificados: la tarea en segundo plano los lee pronto, después de su análisis antivirus si el análisis está activado.}}",
  "preservation.formats.last": "Última identificación: {when, date, medium}.",
  "preservation.formats.never": "Todavía no se ha identificado nada.",
  "preservation.formats.copies":
    "Copias de preservación: {count, plural, =0 {ninguna creada todavía} one {# TIFF de referencia creado} other {# TIFF de referencia creados}} ({size}) a partir de imágenes cuyo formato está en riesgo; los originales se conservan tal como estaban. No copiadas: {unsupported, number} en un tipo de imagen que Oculus no puede leer, {large, number} demasiado grandes, {damaged, number} que no se pudieron leer, {later, number} por intentar de nuevo más tarde.",
  "preservation.formats.empty": "Todavía no se ha identificado ningún archivo guardado.",
  "preservation.formats.caption": "Archivos guardados por formato",
  "preservation.formats.col.format": "Formato",
  "preservation.formats.col.puid": "ID de PRONOM",
  "preservation.formats.col.risk": "Riesgo",
  "preservation.formats.col.files": "Archivos",
  "preservation.formats.col.size": "Tamaño",
  "preservation.formats.col.file": "Archivo",
  "preservation.formats.no_puid": "ninguno",
  "preservation.formats.held_by": "{count, plural, one {en # archivo} other {en # archivos}}",
  "preservation.formats.risk.preferred": "Preferido",
  "preservation.formats.risk.acceptable": "Aceptable",
  "preservation.formats.risk.at_risk": "En riesgo",
  "preservation.formats.risk.unidentified": "Formato no identificado",
  "preservation.formats.at_risk_title": "Archivos en riesgo o sin identificar",
  "preservation.formats.at_risk_none": "Ningún archivo está en riesgo ni sin identificar.",
  "preservation.formats.at_risk_more": "Solo se muestran los primeros {count, number}.",
  "preservation.formats.again": "Identificar todo de nuevo",
  "preservation.formats.again_help":
    "Después de instalar en el servidor un identificador de formatos como Siegfried, la tarea en segundo plano puede volver a leer todos los archivos.",
  "preservation.formats.again_done":
    "{count, plural, =0 {No hay nada que identificar de nuevo.} one {La tarea en segundo plano volverá a identificar # archivo.} other {La tarea en segundo plano volverá a identificar # archivos.}}",
  "preservation.fixity.tab": "Comprobaciones de integridad",
  "preservation.bags.tab": "Paquetes",
  "preservation.fixity.title": "Comprobaciones de integridad",
  "preservation.fixity.lead":
    "La tarea en segundo plano vuelve a leer cada archivo guardado y lo compara con la suma de verificación (SHA-256) creada cuando se subió, poco a poco, con el objetivo de comprobar cada archivo al menos cada {days, number} días. Un archivo que cambió, desapareció o no se pudo leer aparece aquí y en la lista de Problemas; Oculus nunca lo cambia ni lo reemplaza. Estas son herramientas para avanzar hacia los niveles 2 a 3 de NDSA (v2.1); no certifican nada.",
  "preservation.fixity.not_permitted":
    "Solo los administradores del sistema pueden ver las comprobaciones de integridad.",
  "preservation.fixity.unreadable":
    "No se pudieron leer las comprobaciones de integridad: {problem}",
  "preservation.fixity.failing":
    "{count, plural, one {# archivo guardado no superó su última comprobación.} other {# archivos guardados no superaron su última comprobación.}}",
  "preservation.fixity.overdue":
    "{count, plural, one {No se ha confirmado que # archivo guardado siga sin cambios en los últimos {days, number} días.} other {No se ha confirmado que # archivos guardados sigan sin cambios en los últimos {days, number} días.}} La tarea en segundo plano puede necesitar más tiempo: compruebe que cron se ejecute.",
  "preservation.fixity.contents":
    "{count, plural, =0 {No hay archivos guardados.} one {# archivo guardado (los bytes de cada archivo se cuentan una sola vez).} other {# archivos guardados (los bytes de cada archivo se cuentan una sola vez).}}",
  "preservation.fixity.current":
    "{count, plural, one {# sin cambios en los últimos {days, number} días, o subido desde entonces.} other {# sin cambios en los últimos {days, number} días, o subidos desde entonces.}}",
  "preservation.fixity.never_checked":
    "{count, plural, one {# aún sin comprobar desde que se subió.} other {# aún sin comprobar desde que se subieron.}}",
  "preservation.fixity.last": "Última comprobación: {when, date, medium}.",
  "preservation.fixity.never": "Todavía no se ha comprobado nada.",
  "preservation.fixity.failing_title": "Archivos que no superaron su última comprobación",
  "preservation.fixity.failing_none": "Ningún archivo falló en su última comprobación.",
  "preservation.fixity.failing_more": "Solo se muestran los {count, number} más recientes.",
  "preservation.fixity.row":
    "{failure, select, mismatch {su copia guardada cambió} missing {falta su copia guardada} other {no se pudo leer su copia guardada}} (comprobado el {when, date, medium}; sin cambios por última vez el {ok, date, medium})",
  "preservation.fixity.other_file":
    "Un archivo guardado fuera de los registros (un archivo de ingreso, un logotipo o imagen del sitio, un archivo de formulario de donación o un original EAD; su suma de verificación empieza por {content})",
  "preservation.fixity.failures": "{count, plural, other {(# comprobaciones fallidas)}}",
  "preservation.fixity.held_by": "{count, plural, one {en # archivo} other {en # archivos}}",
  "preservation.fixity.repair_help":
    "Vuelva a colocar el archivo desde una copia de seguridad que sepa que está bien; adjuntar el mismo archivo a otro registro también reemplaza una copia que cambió. Un archivo fallido se vuelve a comprobar cada semana.",
  "sheet.cell_forms":
    "Cómo escribir una celda: un número de ID como TIPO: número (solo el número si el campo tiene un único tipo); un enlace como https://… o Etiqueta <https://…>; sí o no como yes o no; coordenadas como 29.46, -95.05; dinero como 12.50 USD; una medida como 10 x 20 cm; una duración como 1 h 30 min o PT1H30M; varios valores en una celda separados por |. Las palabras que da el CSV de un informe (1,250.00 USD, 8 × 10 in. (20.3 × 25.4 cm)) también se vuelven a leer. Los términos y lugares se buscan por nombre, y un enlace a un registro por su título o número de ID. Los derechos no se leen.",
  "picker.search": "Buscar",
  "picker.words": "{label}: palabras que buscar",
  "picker.none": "No se encontró nada.",
  "picker.choose": "Elegir",
  "picker.chosen": "{label}: {title}",
  "picker.clear": "Cambiar",
  "readingroom.copies": "Copias hechas",
  "readingroom.statistics": "Estadísticas",
  "readingroom.copies.lead":
    "Fotos, escaneos y fotocopias que los investigadores hicieron o pidieron, anotados en el registro para derechos y tarifas. Privado para el personal.",
  "readingroom.copies.add": "Anotar copias hechas",
  "readingroom.copies.researcher": "Investigador",
  "readingroom.copies.record": "Registro copiado",
  "readingroom.copies.method": "Cómo",
  "readingroom.copies.method.photo": "Foto",
  "readingroom.copies.method.scan": "Escaneo",
  "readingroom.copies.method.photocopy": "Fotocopia",
  "readingroom.copies.method.other": "Otro",
  "readingroom.copies.by": "Hechas por",
  "readingroom.copies.by.researcher": "El investigador",
  "readingroom.copies.by.staff": "El personal",
  "readingroom.copies.count": "Cuántas",
  "readingroom.copies.day": "Día en que se hicieron",
  "readingroom.copies.use": "Para qué",
  "readingroom.copies.use.none": "No se indicó",
  "readingroom.copies.use.private_study": "Estudio privado",
  "readingroom.copies.use.publication": "Publicación",
  "readingroom.copies.use.exhibition": "Exposición",
  "readingroom.copies.use.broadcast": "Radiodifusión",
  "readingroom.copies.use.other": "Otro",
  "readingroom.copies.fee": "Tarifa cobrada",
  "readingroom.copies.currency": "Moneda (como USD)",
  "readingroom.copies.note": "Nota",
  "readingroom.copies.save": "Guardar esta anotación",
  "readingroom.copies.empty": "Todavía no se han anotado copias.",
  "readingroom.copies.hidden": "Un registro que usted no puede abrir",
  "readingroom.copies.more": "Solo se muestran las copias más recientes.",
  "readingroom.copies.col.when": "Día",
  "readingroom.copies.col.how": "Cómo y cuántas",
  "readingroom.copies.col.fee": "Tarifa",
  "readingroom.copies.how": "{method}, {count, plural, one {# copia} other {# copias}}, por {by}",
  "readingroom.stats.lead":
    "Cómo se usó la sala de lectura, mes por mes, sin nombres: visitas, objetos entregados, los registros más solicitados y los temas.",
  "readingroom.stats.site": "Sala de lectura",
  "readingroom.stats.from": "Desde el mes (AAAA-MM)",
  "readingroom.stats.to": "Hasta el mes (AAAA-MM)",
  "readingroom.stats.show": "Mostrar",
  "readingroom.stats.totals":
    "{visits, plural, one {# visita} other {# visitas}} y {out, plural, one {# objeto entregado} other {# objetos entregados}}.",
  "readingroom.stats.month": "Mes",
  "readingroom.stats.visits": "Visitas",
  "readingroom.stats.out": "Objetos entregados",
  "readingroom.stats.records": "Registros más solicitados",
  "readingroom.stats.times": "Veces entregado",
  "readingroom.stats.topics": "Temas",
  "readingroom.stats.researchers": "Investigadores",
  "readingroom.stats.none": "No hay nada en estos meses.",
  "readingroom.stats.hidden": "Un registro que usted no puede abrir",
  "movements.party_record": "{label}: un registro de persona, familia u organización",
  "movements.object_record": "Registro del objeto {number}",
  "movements.intake": "La recepción que devuelve esta salida",
  "movements.intake.none": "Ninguna",
  "movements.moveout.heading": "Trasladar los objetos fuera del almacenamiento",
  "movements.moveout.lead":
    "Cada objeto catalogado de una salida ya realizada recibe su traslado de salida en el registro de almacenamiento, como los objetos de un préstamo: elija adónde fue.",
  "movements.moveout.where": "Adónde fue el objeto {number}",
  "movements.moveout.record": "Anotar el traslado de salida",
  "movements.moveout.done": "Objeto {number}: su traslado de salida quedó anotado.",
  "movements.moveout.none":
    "Ninguno de los objetos de esta salida está vinculado todavía a un registro.",
  "movements.moveout.saved": "El traslado de salida quedó anotado.",
  "assessment.title": "Evaluaciones",
  "assessment.lead":
    "Estudios de su estado de conservación, resguardo, procesamiento, valor para la investigación y prioridad, los más recientes primero. Solo para el personal.",
  "assessment.none": "Todavía no hay evaluaciones.",
  "assessment.current": "Actual",
  "assessment.add": "Agregar una evaluación",
  "assessment.save": "Guardar la evaluación",
  "assessment.added": "Evaluación agregada.",
  "assessment.on": "Día en que se evaluó",
  "assessment.on_help": "AAAA-MM-DD, no posterior a hoy.",
  "assessment.by": "Quién lo evaluó",
  "assessment.condition": "Estado de conservación",
  "assessment.condition_note": "Notas sobre el estado de conservación",
  "assessment.housing": "Necesidades de resguardo",
  "assessment.processing": "Procesamiento",
  "assessment.percent": "Porcentaje procesado (1 a 99)",
  "assessment.research_value": "Valor para la investigación",
  "assessment.priority": "Prioridad",
  "assessment.linear_feet": "Pies lineales",
  "assessment.items": "Objetos",
  "assessment.valuation": "Valoración",
  "assessment.amount": "Importe",
  "assessment.amount_help": "Cifras, con dos como máximo después del punto: 1250 o 1250.50.",
  "assessment.currency": "Moneda",
  "assessment.valuation_note": "Notas de la valoración",
  "assessment.valuation_hidden":
    "Hay una valoración anotada; solo pueden verla quienes pueden editar esto.",
  "assessment.note": "Notas",
  "assessment.none_chosen": "Sin evaluar",
  "assessment.any": "Cualquiera",
  "assessment.recorded": "Anotado el {when}",
  "assessment.by_you": "Anotado el {when} por usted",
  "assessment.summary": "{on}, por {by}",
  "assessment.housing_list": "Necesidades de resguardo: {needs}",
  "assessment.processing_partly": "Procesado en parte ({percent, number} por ciento)",
  "assessment.condition.good": "Bueno",
  "assessment.condition.fair": "Regular",
  "assessment.condition.needs_conservation": "Necesita conservación",
  "assessment.housing.rehouse": "Cambiar el resguardo",
  "assessment.housing.mould": "Moho",
  "assessment.housing.pests": "Plagas",
  "assessment.housing.fragile": "Frágil",
  "assessment.processing.unprocessed": "Sin procesar",
  "assessment.processing.partly": "Procesado en parte",
  "assessment.processing.processed": "Procesado",
  "assessment.level.low": "Bajo",
  "assessment.level.medium": "Medio",
  "assessment.level.high": "Alto",
  "assessment.level.urgent": "Urgente",
  "assessment.report_title": "Informe de evaluación",
  "assessment.report_lead":
    "La evaluación actual de cada uno de los registros evaluados de {site}, para solicitudes de subvención y planificación. Solo para el personal.",
  "assessment.report_count":
    "{count, plural, =0 {Ningún registro evaluado coincide} one {# registro evaluado} other {# registros evaluados}}",
  "assessment.report_more":
    "Hay más registros evaluados de los que lista un informe; filtre para ver el resto.",
  "assessment.report_totals": "{feet, number} pies lineales y {items, number} objetos en total.",
  "assessment.report_value": "Valorado en {amount} {currency} en total.",
  "assessment.report_download": "Descargar como CSV",
  "assessment.report_title_column": "Registro",
  "hidden.title": "Ocultar al público",
  "hidden.help":
    "Un recurso oculto puede seguir publicado: se muestran su título y descripción, pero sus archivos nunca se muestran ni se descargan en los sitios públicos. Los visitantes ven «Disponible para consulta en persona» en su lugar.",
  "hidden.switch": "Ocultar al público",
  "shares.offer.shown_while_locked":
    "Mostrarlo públicamente allí incluso mientras este sitio esté bloqueado o restringido",
  "shares.offer.shown_while_locked_help":
    "Si este sitio pide contraseña a los visitantes o está cerrado al público, el otro sitio muestra este registro y sus escaneos a todos solo cuando esta casilla está marcada. Si no se marca, no aparecen en el otro sitio mientras este sitio esté bloqueado.",
  "hidden.since": "Oculto desde {when}",
  "hidden.publisher_only": "Solo alguien que pueda publicarlo puede volver a mostrarlo al público.",
  "hidden.done.hidden":
    "Oculto al público. Sus archivos ya no se muestran ni se descargan en los sitios públicos.",
  "hidden.done.shown": "Se muestra de nuevo al público, como los archivos de un recurso publicado.",
  "hidden.unreadable": "No se pudo cargar si está oculto. {problem}",
  "hidden.problem.not_permitted": "No tiene permiso para hacer esto.",
  "hidden.problem.not_an_asset": "Solo los archivos de un recurso digital se ocultan al público.",
  "hidden.call.hide": "ocultar sus archivos al público",
  "hidden.call.show": "volver a mostrar sus archivos al público",
  "sign_in_pictures.title": "Usar en las pantallas de inicio de sesión",
  "sign_in_pictures.help":
    "Las imágenes elegidas llenan las pantallas de inicio de sesión por turnos, en lugar de los iconos que caen, cada una con su línea de crédito. Una se muestra solo mientras su recurso está publicado en un sitio abierto a todos y no está oculto al público.",
  "sign_in_pictures.credit": "Línea de crédito",
  "sign_in_pictures.credit_help":
    "Se muestra sobre la imagen, por ejemplo el fotógrafo y el año. Una línea.",
  "sign_in_pictures.choose": "Usar en las pantallas de inicio de sesión",
  "sign_in_pictures.save": "Guardar la línea de crédito",
  "sign_in_pictures.remove": "Quitar de las pantallas de inicio de sesión",
  "sign_in_pictures.count":
    "{count, plural, =0 {Aún no hay imágenes elegidas} one {# imagen elegida} other {# imágenes elegidas}} de {max, number}.",
  "sign_in_pictures.list": "Imágenes en las pantallas de inicio de sesión",
  "sign_in_pictures.unreadable":
    "No se pudieron cargar las imágenes de inicio de sesión. {problem}",
  "sign_in_pictures.done.chosen": "Agregada a las pantallas de inicio de sesión.",
  "sign_in_pictures.done.saved": "Línea de crédito guardada.",
  "sign_in_pictures.done.removed": "Quitada de las pantallas de inicio de sesión.",
  "sign_in_pictures.problem.credit":
    "Una línea de crédito es una sola línea de 1 a 200 caracteres.",
  "sign_in_pictures.problem.too_many":
    "Las pantallas de inicio de sesión admiten como máximo 12 imágenes. Quite una primero.",
  "sign_in_pictures.problem.not_an_asset":
    "Solo la imagen de un recurso digital se muestra al iniciar sesión.",
  "adjust.title": "Girar y corregir las imágenes",
  "adjust.help":
    "Gire, voltee, recorte o ajuste los tonos de una imagen tal como la muestra Oculus, aquí y en los sitios públicos. El archivo subido nunca cambia: «Volver al original subido» deshace todo.",
  "adjust.unreadable": "No se pudieron leer los ajustes de las imágenes: {problem}",
  "adjust.picture": "Imagen",
  "adjust.picture_n": "Imagen {n}",
  "adjust.picture_n_adjusted": "Imagen {n} (ajustada)",
  "adjust.turn_group": "Girar y voltear",
  "adjust.rotate_left": "Girar a la izquierda",
  "adjust.rotate_right": "Girar a la derecha",
  "adjust.rotate_180": "Poner al revés",
  "adjust.flip_horizontal": "Voltear de izquierda a derecha",
  "adjust.flip_vertical": "Voltear de arriba abajo",
  "adjust.crop_turn_note": "Girar o voltear quita el recorte: vuelva a definirlo después.",
  "adjust.tone_group": "Tono",
  "adjust.greyscale": "Blanco y negro",
  "adjust.invert": "Invertir (un negativo escaneado)",
  "adjust.brightness": "Brillo (-100 a 100)",
  "adjust.contrast": "Contraste (-100 a 100)",
  "adjust.levels_group": "Niveles",
  "adjust.levels": "Niveles",
  "adjust.levels_black": "Punto negro (0 a 254)",
  "adjust.levels_white": "Punto blanco (1 a 255)",
  "adjust.levels_gamma": "Gamma (0.1 a 10)",
  "adjust.crop_group": "Recorte",
  "adjust.crop": "Recortar",
  "adjust.crop_x": "Desde la izquierda (píxeles)",
  "adjust.crop_y": "Desde arriba (píxeles)",
  "adjust.crop_width": "Ancho (píxeles)",
  "adjust.crop_height": "Alto (píxeles)",
  "adjust.not_a_recipe":
    "Estos ajustes no se pueden usar: el punto negro debe estar por debajo del punto blanco, y cada número dentro de su intervalo.",
  "adjust.preview_failed":
    "No se pudo generar una vista previa: puede que el recorte no quepa en esta imagen o que el servidor esté ocupado. Intente de nuevo en un momento.",
  "adjust.preview_alt": "Vista previa de la imagen con estos ajustes",
  "adjust.preview_unsaved": "Vista previa, aún sin guardar.",
  "adjust.preview_saved": "Como se muestra ahora.",
  "adjust.save": "Guardar",
  "adjust.save_all": "Guardar para todas las imágenes",
  "adjust.reset": "Volver al original subido",
  "adjust.undo": "Deshacer cambios",
  "adjust.done.saved": "Guardado. La imagen se muestra así en todas partes.",
  "adjust.done.saved_all": "Guardado para todas las imágenes de este objeto.",
  "adjust.done.reset": "La imagen se muestra de nuevo como se subió.",
  "adjust.problem.not_permitted":
    "No puede cambiar estas imágenes. En un objeto publicado, cambiarlas requiere además el derecho de publicarlo.",
  "adjust.problem.crop_set":
    "Una imagen recortada no se puede girar de esta manera. Quite primero el recorte.",
  "text_panel.open": "Texto de {name}",
  "text_panel.title": "Texto de {name}",
  "text_panel.lead":
    "Las palabras de cada página, leídas por máquina o escritas por una persona. Corrija una página y guárdela como revisada; solo el texto que alguien decidió publicar aparece en el sitio público.",
  "text_panel.close": "Cerrar el texto",
  "text_panel.loading": "Cargando el texto…",
  "text_panel.load_failed": "No se pudo cargar el texto.",
  "text_panel.page": "Página",
  "text_panel.page_of": "Página {page}",
  "text_panel.add_page": "Escribir el texto de una página",
  "text_panel.none": "Este archivo todavía no tiene texto.",
  "text_panel.image_alt": "La imagen de la página de {name}",
  "text_panel.image_note": "La imagen muestra la primera página del archivo.",
  "text_panel.machine": "Leído por máquina",
  "text_panel.machine_help":
    "Leído por máquina; puede contener errores hasta que alguien lo revise.",
  "text_panel.confidence": "La máquina tenía un {confidence}% de seguridad en sus palabras.",
  "text_panel.person": "Revisado por una persona",
  "text_panel.public": "En el sitio público",
  "text_panel.staff_only": "Solo para el personal",
  "text_panel.field": "Texto de la página {page}",
  "text_panel.save": "Guardar como revisado",
  "text_panel.saving": "Guardando…",
  "text_panel.saved": "Guardado como revisado.",
  "text_panel.publish": "Publicar este texto",
  "text_panel.unpublish": "Retirar este texto del sitio público",
  "text_panel.published": "El texto de esta página está en el sitio público donde está el archivo.",
  "text_panel.unpublished": "El texto de esta página es de nuevo solo para el personal.",
  "text_panel.conflict":
    "Otra persona guardó esta página mientras usted trabajaba. Cárguela de nuevo para ver su texto.",
  "text_panel.reload": "Cargar de nuevo",
  "text_panel.read": "Leer el texto",
  "text_panel.read_help":
    "Oculus lee las páginas del archivo por máquina en segundo plano, en los idiomas del sitio. Una página que una persona revisó nunca se reemplaza.",
  "text_panel.read_asked":
    "Solicitado. El texto aparecerá aquí cuando la tarea en segundo plano haya leído el archivo.",
  "text_panel.waiting": "En espera de lectura por máquina.",
  "text_panel.problem.too_large": "Demasiado grande para leerlo por máquina.",
  "text_panel.problem.unreadable": "La máquina no pudo leer este archivo.",
  "text_panel.problem.no_language":
    "Ninguno de los idiomas solicitados se puede leer en este servidor.",
  "text_panel.problem.failed": "La lectura falló; se intentará de nuevo más tarde.",
  "text_panel.problem.timeout": "La lectura tardó demasiado; se intentará de nuevo más tarde.",
  "audit.page_text_all.everywhere":
    "Se pidió el texto de {count, plural, one {# archivo aún no leído} other {# archivos aún no leídos}}, en todos los sitios{stopped, select, yes {, junto con los que se habían detenido} other {}}",
  "audit.page_text_all.gone": "un sitio ya eliminado",
  "audit.page_text_all.site":
    "Se pidió el texto de {count, plural, one {# archivo aún no leído} other {# archivos aún no leídos}}, en {site}{stopped, select, yes {, junto con los que se habían detenido} other {}}",
  "audit.page_text.read":
    "Se leyó por máquina el texto de la página {page} de un archivo de {record}",
  "audit.page_text.added": "Se agregó el texto de la página {page} de un archivo de {record}",
  "audit.page_text.replaced": "Se cambió el texto de la página {page} de un archivo de {record}",
  "audit.page_text.published": "Se publicó el texto de la página {page} de un archivo de {record}",
  "audit.page_text.unpublished":
    "Se retiró del sitio público el texto de la página {page} de un archivo de {record}",
  "audit.page_text.removed": "Se quitó el texto de la página {page} de un archivo de {record}",
  "audit.page_text.removed_with_file":
    "Se quitó el texto de la página {page}, junto con su archivo, de {record}",
  "audit.hidden_asset.hidden": "Se ocultaron al público los archivos de {record}",
  "audit.hidden_asset.shown": "Se volvieron a mostrar al público los archivos de {record}",
  "audit.image_adjustment.set": "Se ajustó una imagen de {record}: {changes}",
  "audit.image_adjustment.reset": "Se volvió a poner una imagen de {record} como se subió",
  "audit.image_adjustment.unreadable": "Se ajustó una imagen de {record}",
  "audit.image_adjustment.turned_right": "girada un cuarto a la derecha",
  "audit.image_adjustment.turned_half": "girada media vuelta",
  "audit.image_adjustment.turned_left": "girada un cuarto a la izquierda",
  "audit.image_adjustment.flipped": "volteada",
  "audit.image_adjustment.cropped": "recortada",
  "audit.image_adjustment.toned": "tono cambiado",
  "audit.image_adjustment.list_separator": ", ",
  "two_step.set_up_link_label": "Código de configuración del correo",
  "two_step.set_up_link_help":
    "Un administrador del sistema restableció su inicio de sesión en dos pasos. El correo que le enviaron tiene un código de configuración de un solo uso.",
  "two_step.set_up_link_missing":
    "Escriba el código de configuración del correo que envió un administrador del sistema.",
  "two_step.set_up_link_wrong":
    "Ese código de configuración no es correcto o venció. Use el código del correo más reciente o pida a un administrador del sistema que restablezca de nuevo su inicio de sesión en dos pasos.",
  "scan_move.title": "Trasladar escaneando",
  "scan_move.help":
    "Escanee el código de barras de una caja o el número de ID de un objeto, luego el código de barras del lugar adonde va y confirme. Nada se mueve hasta que confirme.",
  "scan_move.form": "Escanear",
  "scan_move.scan_what": "Escanee la caja o el objeto que va a mover",
  "scan_move.scan_where": "Escanee el código de barras del lugar adonde va",
  "scan_move.next": "Siguiente",
  "scan_move.chosen": "Moviendo: {what}",
  "scan_move.destination": "A: {to}",
  "scan_move.confirm": "Mover {what} a {to}",
  "scan_move.choices": "Registros que coinciden",
  "scan_move.done": "Movidos hasta ahora",
  "scan_move.moved": "Se movió {what} a {to}.",
  "scan_move.nothing_found":
    "Ninguna caja tiene el código de barras {code} y ningún registro de este sitio coincide.",
  "scan_move.no_such_place": "Ningún contenedor tiene el código de barras {code}.",
  "labels.qr": "Agregar un código QR a las etiquetas de objetos",
  "labels.qr_help":
    "Abre la página pública del propio objeto (la dirección nunca cambia y la página responde «no encontrado» mientras el objeto no está publicado). Los objetos de un sitio sin dirección pública se imprimen sin él.",
  "favicon.label": "El icono del sitio",
  "favicon.help":
    "La imagen pequeña en la pestaña del navegador para las páginas públicas de este sitio. Primero agregue en Medios una imagen cuadrada (de 32 a 512 píxeles, 256 KB como máximo); hasta que elija una, las páginas muestran el icono de Oculus.",
  "favicon.none": "Ningún icono elegido: el icono de Oculus",
  "favicon.unavailable": "El icono elegido antes (ya no está disponible: elija otro o ninguno)",
  "labels.layout": "Qué muestra cada etiqueta de objeto",
  "labels.layout_item":
    "Etiqueta de objeto: número de ID, título, a qué pertenece y un código de barras",
  "labels.layout_exhibit": "Cédula de exposición: título, autor y fecha, para los visitantes",
  "labels.layout_tag": "Etiqueta colgante: número de ID, título y un código de barras, sin lugar",
  "labels.credit": "Agregar la línea de crédito a las cédulas de exposición",
  "labels.credit_help":
    "Las líneas de crédito son campos solo para el personal y pueden nombrar a un donante, así que se imprimen solo si marca esta casilla.",
  "category_icons.title": "Iconos para las categorías de exploración",
  "category_icons.help":
    "La página de inicio pública muestra uno de estos iconos junto a cada tipo de registro. Donde no elija ninguno, el icono depende del nombre del tipo.",
  "category_icons.default": "Ningún icono elegido: decide el nombre.",
  "category_icons.change": "Cambiar el icono de {name}",
  "category_icons.picker": "Icono de {name}",
  "people.grant.waiting":
    "{name} pidió {asked} que se le nombre administrador del sistema. Espera la confirmación de otro administrador del sistema, hasta {until}.",
  "people.grant.confirm": "Confirmar…",
  "people.grant.cancel": "Cancelar la solicitud…",
  "people.grant.cancel_title": "¿Cancelar esta solicitud?",
  "people.grant.cancel_label": "Cancelar la solicitud",
  "people.grant.cancelled": "La solicitud está cancelada. No cambió nada.",
  "people.grant.ask": "Pedir que se nombre un administrador del sistema…",
  "people.grant.needs_second":
    "Mientras haya otro administrador del sistema, uno pide nombrar a alguien administrador del sistema y otro lo confirma.",
  "people.grant.only_one":
    "Usted es el único administrador del sistema, así que hace el nombramiento usted mismo, con su código.",
  "people.grant.ask_title": "¿Pedir a otro administrador del sistema que confirme?",
  "people.grant.ask_label": "Pedir",
  "people.grant.ask_body":
    "Esa persona administraría todas las organizaciones, personas y ajustes de este servidor. Mientras haya más de un administrador del sistema, uno lo pide y otro lo confirma.",
  "people.grant.asked":
    "Solicitado. Otro administrador del sistema lo confirma desde esta página dentro de siete días, y se avisa por correo a todos los administradores del sistema.",
  "collections.sorted_by_title":
    "Esta unidad tiene muchísimas partes, así que están ordenadas por título, no por identificador.",
  "setup.title": "Revisar mi configuración",
  "setup.menu": "Revisar mi configuración",
  "setup.step": "Paso {step, number} de {steps, number}",
  "setup.welcome_title": "Le damos la bienvenida a Oculus",
  "setup.welcome_lead":
    "Esto revisa que Oculus esté bien configurado en este servidor, una cosa a la vez, y dice claramente qué cambiar. Los ajustes del servidor quedan en la configuración del servidor: aquí no se escribe nada secreto.",
  "setup.start": "Comenzar",
  "setup.next": "Siguiente",
  "setup.back": "Atrás",
  "setup.passed": "Correcto",
  "setup.warning": "Advertencia",
  "setup.failed": "Error",
  "setup.fix": "Solución: {fix}",
  "setup.org_title": "Su organización",
  "setup.org_name": "Nombre: {name}",
  "setup.org_time_zone": "Zona horaria: {zone}",
  "setup.org_time_zone_unset":
    "Todavía no se ha elegido una zona horaria, así que los días se cuentan en UTC.",
  "setup.org_time_zone_fix": "Elíjala en Configuración del sistema › Zona horaria.",
  "setup.org_more":
    "La dirección y el correo de contacto se guardan con la organización; vuelva a esta revisión cuando quiera para cambiarlos.",
  "setup.org_address": "Dirección postal",
  "setup.org_address_help": "Hasta 8 líneas. Déjela vacía para quitarla.",
  "setup.org_address_missing": "Todavía no se ha guardado ninguna dirección postal.",
  "setup.org_email": "Correo de contacto",
  "setup.org_email_help":
    "Adonde el público y otras organizaciones pueden escribirle, como info@example.org.",
  "setup.org_email_missing": "Todavía no se ha guardado ningún correo de contacto.",
  "setup.org_save": "Guardar la dirección y el correo",
  "setup.org_saved": "Guardado.",
  "setup.server_title": "Lo que está definido en el servidor",
  "setup.server_lead":
    "Cada cosa que Oculus necesita de este servidor, revisada ahora. Una solución nombra el ajuste que se debe cambiar en la configuración del servidor; reinicie Oculus después de cambiar alguno.",
  "setup.checking": "Revisando…",
  "setup.secret_key": "La clave secreta",
  "setup.secret_key_ok":
    "OCULUS_SECRET_KEY está definida. Guarde una copia en un lugar seguro fuera del servidor, como un administrador de contraseñas: sin ella, no se pueden leer las copias de seguridad de los ajustes sellados.",
  "setup.secret_key_missing":
    "OCULUS_SECRET_KEY no está definida en la configuración del servidor. Defínala como indica la guía de instalación, guarde una copia en un lugar seguro y reinicie Oculus.",
  "setup.old_key": "Una clave secreta antigua",
  "setup.old_key_set":
    "OCULUS_SECRET_KEY_PREVIOUS sigue definida. Ejecute npm run reseal-secrets en el servidor y luego quítela.",
  "setup.public_reader": "El lector público",
  "setup.public_reader_ok":
    "Los sitios públicos leen la base de datos mediante su propia conexión de solo lectura.",
  "setup.public_reader_missing":
    "OCULUS_PUBLIC_DATABASE_URL no está definida, así que no se pueden mostrar los sitios públicos. Cree el lector con grant-cli --reader, defina la dirección y reinicie Oculus.",
  "setup.email": "Correo electrónico",
  "setup.email_ok":
    "El correo está configurado. Envíese un mensaje de prueba para asegurarse de que llega.",
  "setup.email_missing":
    "El correo no está configurado, así que no se pueden enviar por correo los códigos de inicio de sesión, las invitaciones ni los restablecimientos. Defina los ajustes OCULUS_SMTP_ (o un servicio de correo) y OCULUS_MAIL_FROM, y reinicie Oculus.",
  "setup.email_send": "Enviarme un mensaje de prueba",
  "setup.email_sent":
    "Enviado. Revise en un minuto su bandeja de entrada (y la carpeta de correo no deseado).",
  "setup.host_checks": "Lo que este alojamiento permite hacer a Oculus",
  "setup.backups_reminder":
    "Copias de seguridad: la revisión del alojamiento de arriba dice cuándo se ejecutó la última. Prográmelas en Configuración del sistema › Copias de seguridad y pruebe restaurar una de vez en cuando.",
  "setup.second_location_reminder":
    "Guarde una segunda copia de cada archivo en otro lugar: defina una segunda ubicación de almacenamiento (OCULUS_SECOND_COPY_DIR, en otro disco, un recurso compartido de red o un depósito de almacenamiento montado; o OCULUS_SECOND_COPY_BUCKET, un depósito compatible con S3 al que se accede por HTTPS). Hasta que se defina una, su revisión de arriba sigue como advertencia, igual que la lista de Problemas. Con una, Oculus copia allí cada archivo, también comprueba esas copias y puede decir cuál copia está bien cuando una se daña.",
  "setup.sites_title": "Direcciones públicas",
  "setup.sites_lead":
    "Cada sitio necesita una dirección pública; de lo contrario, los visitantes no pueden ver sus páginas.",
  "setup.site_ok": "{site}: {address}",
  "setup.site_missing": "{site} todavía no tiene dirección pública.",
  "setup.site_fix":
    "Asígnele una en Configuración del sistema › Sitios, o en la configuración del servidor (OCULUS_PUBLIC_SITES, u OCULUS_PATH_SITES en alojamiento compartido).",
  "setup.no_sites": "Todavía no hay sitios.",
  "setup.sign_in_title": "Reglas de inicio de sesión",
  "setup.sign_in_lead":
    "Elija si todos o solo los administradores usan el inicio de sesión en dos pasos, y cuánto dura una sesión sin uso.",
  "setup.sign_in_link": "Abrir las reglas de inicio de sesión",
  "setup.sign_in_methods": "Cómo inician sesión las personas",
  "setup.sign_in_two_step": "Todos inician sesión con una contraseña y un segundo paso.",
  "setup.sign_in_password_alone":
    "Quienes no han configurado un segundo paso pueden iniciar sesión solo con la contraseña.",
  "setup.sign_in_password_fix": "Desmarque «Solo contraseña» en las reglas de inicio de sesión.",
  "setup.sign_in_idle": "Una sesión sin uso termina después de",
  "setup.sign_in_absolute": "Toda sesión termina después de",
  "setup.sign_in_minutes": "{minutes, plural, one {# minuto} other {# minutos}}",
  "setup.managers_title": "Un segundo administrador del sistema",
  "setup.managers_ok":
    "{count, plural, one {# administrador del sistema} other {# administradores del sistema}}: si uno se va, otro puede seguir administrando Oculus.",
  "setup.managers_one":
    "Usted es el único administrador del sistema. Nombre a un segundo, para que la organización no se quede sin acceso si una persona se va.",
  "setup.managers_link": "Abrir Personas",
  "setup.updates_title": "Actualizaciones",
  "setup.updates_lead":
    "Cómo llegan a este servidor las versiones nuevas de Oculus y si se instalan solas.",
  "setup.updates_link": "Abrir Actualizaciones",
  "setup.finish_title": "Revisión terminada",
  "setup.finish_ok": "Todo lo revisado está correcto.",
  "setup.finish_problems":
    "{count, plural, one {# cosa necesita} other {# cosas necesitan}} atención: vea los pasos marcados como Error o Advertencia.",
  "setup.first_site": "Configure su primer sitio",
  "setup.again": "Revisar de nuevo",
  "setup.finish_button": "Terminar la configuración",
  "setup.finished_on": "La configuración se terminó el {when}.",
  "problem.unreachable": "No se pudo conectar con Oculus. Revise la conexión e intente de nuevo.",
  "problem.rate_limited":
    "Demasiados intentos desde aquí en poco tiempo. Espere un minuto e intente de nuevo.",
  "problem.unknown": "Algo salió mal. Intente de nuevo.",
  "wizard.add_item.title": "Catalogar un objeto",
  "wizard.add_item.no_rights": "Su rol en este sitio no incluye crear registros de objetos.",
  "wizard.add_item.no_template":
    "Todavía no hay una plantilla para objetos. Un administrador del sistema puede agregar una en Configuración, Plantillas.",
  "wizard.back_to_wizards": "← Asistentes",
  "wizard.add_item.lead":
    "Una fotografía, documento, objeto, libro o grabación. Una pregunta a la vez; puede detenerse y continuar más tarde.",
  "wizard.add_item.what_kind": "¿Qué tipo de objeto?",
  "wizard.add_item.title_label": "Título",
  "wizard.send_for_approval": "Guardar y enviar a aprobación",
  "wizard.date_words.empty": "Primero escriba la fecha con palabras.",
  "wizard.date_words.unreadable":
    "No se puede leer eso como fecha. Pruebe con un año, una década como 1950s o about 1920.",
  "wizard.date_words.label": "¿No está seguro de la fecha exacta? Dígala con palabras",
  "wizard.date_words.help": "Por ejemplo: about 1920, the 1950s, June 5 1920, before 1900.",
  "wizard.date_words.show": "Mostrar la fecha",
  "wizard.date_words.use": "Usar esta fecha",
  "wizard.date_words.makes": "Con eso la fecha es",
  "wizard.add_item.send_for_approval": "Guardar y enviar a aprobación",
  "wizard.add_item.sent_for_approval": "un registro enviado a aprobación",
  "wizard.add_loan.title": "Prestar un objeto",
  "wizard.add_loan.no_rights": "Su rol en este sitio no incluye prestar objetos.",
  "wizard.add_loan.lead":
    "Un préstamo concedido: quién lo pide, para qué, cuándo, qué objetos, el valor y las condiciones. Se guarda como solicitud; la revisión de estado de conservación, el acuerdo y la devolución están en la página propia del préstamo.",
  "wizard.add_loan.chosen": "Elegido:",
  "wizard.add_loan.find_borrower": "Buscar al prestatario en el catálogo",
  "wizard.add_loan.purpose": "Propósito",
  "wizard.add_loan.goes_out": "Sale el",
  "wizard.add_loan.due_back": "Debe devolverse el",
  "wizard.add_loan.items_aria": "Objetos de este préstamo",
  "wizard.add_loan.remove": "Quitar",
  "wizard.add_loan.find_item": "Buscar un objeto para agregar",
  "wizard.add_loan.condition": "Estado de conservación encontrado",
  "wizard.add_loan.checked_by": "Revisado por",
  "wizard.add_loan.condition_note":
    "Lo que encontró (rayones, piezas sueltas, cualquier cosa que vigilar)",
  "wizard.add_borrow.title": "Pedir prestado un objeto",
  "wizard.add_borrow.no_rights": "Su rol en este sitio no incluye registrar préstamos recibidos.",
  "wizard.add_borrow.lead":
    "Un préstamo recibido: de quién, qué objetos, por cuánto tiempo y en qué estado llegan. Se guarda como solicitud de préstamo que puede terminar en la pantalla propia del préstamo.",
  "wizard.add_borrow.chosen": "Elegido:",
  "wizard.add_borrow.find_lender": "Buscar al prestador",
  "wizard.add_borrow.purpose": "Propósito",
  "wizard.add_borrow.arrives": "Llega el",
  "wizard.add_borrow.goes_back": "Se devuelve el",
  "wizard.add_borrow.items_aria": "Objetos de este préstamo",
  "wizard.add_borrow.remove": "Quitar",
  "wizard.add_borrow.find_item": "Buscar un objeto",
  "wizard.add_borrow.insurer": "¿Quién lo asegura?",
  "wizard.add_borrow.kept": "Dónde se guardará y se exhibirá",
  "wizard.add_borrow.kept_help": "Una sala, vitrina o caja, y las condiciones de exhibición.",
  "wizard.add_borrow.number": "Número de préstamo",
  "wizard.add_loan.value": "Valor",
  "wizard.add_loan.value_help": "Solo números, como 2500.00",
  "wizard.add_loan.currency": "Moneda",
  "wizard.add_loan.currency_help": "Tres letras, como USD",
  "wizard.add_loan.insurance": "Seguro",
  "wizard.add_loan.insurance_help": "Quién lo asegura, la póliza y la cobertura.",
  "wizard.add_loan.conditions": "Condiciones",
  "wizard.add_loan.authorised_by": "Autorizado por",
  "wizard.add_loan.authorised_help": "Quién aprobó el préstamo, si ya se aprobó.",
  "wizard.add_loan.number": "Número de préstamo",
  "wizard.team.title": "Agregar un miembro del equipo",
  "wizard.team.no_rights":
    "Solo los administradores del sistema y los administradores del sitio pueden agregar personas. Pídaselo a uno de ellos.",
  "wizard.team.save_again": "Gracias. Ahora elija Guardar otra vez.",
  "wizard.team.lead":
    "Quiénes son, qué harán y dónde. Puede detenerse y continuar más tarde. Al guardar se le pide escribir de nuevo su contraseña.",
  "wizard.team.new_or_existing": "¿Es alguien nuevo o alguien que ya está aquí?",
  "wizard.team.email": "Su dirección de correo electrónico",
  "wizard.team.who": "¿Quién?",
  "wizard.team.job": "Su trabajo",
  "wizard.team.can": "Podrá: {list}.",
  "wizard.team.cannot": "No podrá: {list}.",
  "wizard.team.nothing_yet": "todavía nada",
  "wizard.team.nothing_listed": "nada en la lista",
  "wizard.team.reach": "¿Cuánto del catálogo?",
  "wizard.team.limited_to": "Limitado a:",
  "wizard.team.find_part": "Buscar el fondo, la serie o la colección",
  "wizard.team.site": "Sitio",
  "wizard.team.back_to_people": "Volver a las personas",
  "frame.nav.showings": "Mostrados en varios sitios",
  "frame.nav.inventories": "Comprobaciones de inventario",
  "frame.nav.uses": "Uso de las colecciones",
  "frame.nav.care": "Calendario de cuidados",
  "frame.nav.emergency": "Plan de emergencia",
  "frame.nav.site_people": "Personas en el sitio",
  "frame.my_profile": "Mi perfil público",
  "frame.nav.incidents": "Daños y pérdidas",
  "frame.nav.planning": "Planes, revisiones y auditorías",
  "frame.nav.rights": "Derechos y licencias",
  "frame.nav.copy_requests": "Solicitudes de copias",
  "frame.nav.find": "Buscar una página",
  "frame.nav.find_results": "Páginas encontradas",
  "frame.nav.found":
    "{count, plural, =0 {Ninguna página coincide} one {# página encontrada} other {# páginas encontradas}}",
  "frame.nav.group_count": "{count, plural, one {# página} other {# páginas}}",
  "frame.nav.group.collection": "Colección",
  "frame.nav.group.add": "Agregar e importar",
  "frame.nav.group.review": "Revisión y sitio público",
  "frame.nav.group.donors": "Donantes",
  "frame.nav.group.visitors": "Préstamos y visitantes",
  "frame.nav.group.storage": "Almacenamiento",
  "frame.nav.group.administration": "Administración",
  "frame.nav.people": "Personas",
  "frame.nav.roles": "Roles",
  "frame.nav.audit": "Registro de auditoría",
  "frame.nav.deed_templates": "Plantillas de escrituras",
  "auth.setup.retry_wait":
    "Se envió un código hace un momento. Puede pedir otro en {seconds, plural, one {# segundo} other {# segundos}}.",
  "auth.setup.mail_failed":
    "No se pudo enviar el correo en este momento. Intente de nuevo en un minuto.",
  "auth.setup.warn_title": "Usted es administrador del sistema.",
  "auth.setup.warn_body":
    "Los códigos enviados por correo son menos seguros que una aplicación de autenticación: cualquiera que pueda leer su correo podría iniciar sesión como usted y administrar toda la instalación. Mientras use códigos por correo, no puede restablecer las aplicaciones de autenticación de otras personas. Recomendamos una aplicación de autenticación",
  "auth.setup.warn_only_email":
    ": esta instalación solo permite códigos por correo, lo que puede cambiar en Configuración del sistema, Inicio de sesión en dos pasos.",
  "auth.setup.warn_may_use_email": "Puede seguir usando el correo.",
  "auth.setup.link_wrong":
    "Ese código de configuración no es correcto o venció. Use el correo más reciente de su administrador o pídale que envíe uno nuevo.",
  "auth.setup.ended": "Su sesión terminó. Inicie sesión de nuevo para terminar la configuración.",
  "auth.setup.type_link":
    "Escriba el código de configuración del correo que envió su administrador.",
  "auth.setup.type_app_code": "Escriba el código de 6 dígitos que muestra ahora su aplicación.",
  "auth.setup.codes_title": "Guarde sus códigos de recuperación",
  "auth.setup.codes_intro":
    "Si pierde su teléfono o no puede acceder a su correo, cada uno de estos códigos le permite iniciar sesión una vez en lugar de un código. Solo se muestran ahora.",
  "auth.setup.codes_note":
    "Anótelos o imprímalos y guárdelos en un lugar seguro, lejos de su contraseña. Oculus no puede volver a mostrarlos.",
  "auth.setup.codes_label": "Códigos de recuperación",
  "auth.setup.codes_saved": "He guardado estos códigos en un lugar seguro",
  "auth.setup.codes_continue": "Continuar a Oculus",
  "auth.setup.email_title": "Revise su correo",
  "auth.setup.confirm": "Confirmar",
  "auth.setup.scan_title": "Escanee el código con su aplicación",
  "auth.setup.scan_intro":
    "Abra una aplicación de autenticación en su teléfono (por ejemplo, Google Authenticator, Microsoft Authenticator o 2FAS), agregue una cuenta y escanee este código. Después escriba el código de 6 dígitos que muestre la aplicación.",
  "auth.setup.qr_label": "Código QR para agregar Oculus a su aplicación de autenticación",
  "auth.setup.cant_scan": "¿No puede escanearlo? Escriba esta clave en la aplicación:",
  "auth.setup.app_code_label": "Código de 6 dígitos de la aplicación",
  "auth.setup.title": "Configurar el inicio de sesión en dos pasos",
  "auth.setup.intro_both":
    "Toda cuenta de Oculus inicia sesión con una contraseña y un segundo paso: un código de una aplicación de autenticación en su teléfono o un código enviado a su correo electrónico. La aplicación es más segura; el correo es más sencillo. Configurarlo toma un minuto.",
  "auth.setup.intro_email":
    "Toda cuenta de Oculus inicia sesión con una contraseña y un segundo paso: un código enviado a su correo electrónico. Configurarlo toma un minuto.",
  "auth.setup.intro_app":
    "Toda cuenta de Oculus inicia sesión con una contraseña y un código de una aplicación de autenticación en su teléfono. Configurarlo toma un minuto.",
  "auth.setup.link_label": "Código de configuración del correo",
  "auth.setup.link_help":
    "Su administrador restableció su inicio de sesión en dos pasos. El correo que le envió tiene un código de configuración de un solo uso.",
  "auth.setup.starting": "Iniciando…",
  "auth.setup.start_app": "Usar una aplicación de autenticación",
  "auth.setup.start_email": "Enviarme un código por correo",
  "auth.setup.start": "Comenzar la configuración",
  "auth.setup.start_email_instead": "Mejor enviarme un código por correo",
  "image_rights.title": "Tamaño de imagen y marca de agua",
  "image_rights.help_site":
    "El tamaño máximo en que el público puede ver las imágenes de este sitio y si se les pone una marca de agua. Una colección, un objeto o una imagen pueden tener su propio ajuste; se aplica el más cercano. Los originales siempre quedan solo para el personal.",
  "image_rights.help_record":
    "El tamaño máximo en que el público puede ver las imágenes de aquí y de los niveles inferiores, y si se les pone una marca de agua. Se aplica el ajuste más cercano: el de la imagen, luego el de su objeto, el de sus colecciones y el del sitio. Los originales siempre quedan solo para el personal.",
  "image_rights.unreadable":
    "No se pudieron leer el tamaño de imagen ni la marca de agua: {problem}",
  "image_rights.applies": "Se aplica aquí ahora: {side}; {mark}.",
  "image_rights.full_size": "tamaño completo",
  "image_rights.at_most": "como máximo {side} píxeles en el lado más largo",
  "image_rights.no_watermark": "sin marca de agua",
  "image_rights.watermark_name":
    "el nombre de la organización {where}, con {opacity}% de intensidad",
  "image_rights.watermark_logo":
    "el logotipo de la organización {where}, con {opacity}% de intensidad",
  "image_rights.position.bottom_right": "abajo a la derecha",
  "image_rights.position.bottom_left": "abajo a la izquierda",
  "image_rights.position.top_right": "arriba a la derecha",
  "image_rights.position.top_left": "arriba a la izquierda",
  "image_rights.position.center": "en el centro",
  "image_rights.read_only": "Para cambiar esto se necesita el derecho de publicar aquí.",
  "image_rights.size": "Tamaño que ve el público",
  "image_rights.size_full": "Tamaño completo (o según se haya definido arriba)",
  "image_rights.size_cap": "No mayor de…",
  "image_rights.side": "Lado más largo, en píxeles (de 200 a 30,000)",
  "image_rights.watermark": "Marca de agua",
  "image_rights.watermark_none": "Ninguna (o según se haya definido arriba)",
  "image_rights.watermark_kind_name": "El nombre de la organización",
  "image_rights.watermark_kind_logo": "El logotipo de la organización",
  "image_rights.where": "Dónde",
  "image_rights.opacity": "Intensidad (10 a 100%)",
  "image_rights.save": "Guardar",
  "image_rights.done": "Guardado. El público ve las imágenes así de inmediato.",
  "image_rights.problem.side": "El lado más largo es un número entero de píxeles de 200 a 30,000.",
  "image_rights.problem.watermark": "La intensidad es un porcentaje entero de 10 a 100.",
  "updates.started_now":
    "La tarea de actualización acaba de iniciar. Puede salir de esta página: el avance se muestra aquí y verá un aviso cuando termine la próxima vez que inicie sesión.",
  "updates.stopped":
    "La actualización no terminó: la tarea de actualización se detuvo a medias (es posible que el alojamiento la haya terminado) y el sitio sigue en su versión. Intente de nuevo o espere la próxima ejecución de la tarea; ~/oculus-update.log en el servidor dice más.",
  "updates.check_now.button": "Preguntar a GitHub ahora",
  "updates.check_now.asking": "Preguntando a GitHub…",
  "updates.check_now.when": "Se consultó a GitHub a las {time}.",
  "updates.check_now.kept":
    "A GitHub se le pregunta como máximo una vez por minuto, así que esta es la última respuesta.",
  "updates.check_now.newer":
    "GitHub tiene en {branch} una versión más nueva (commit {commit}) que la que usa este sitio. La tarea de actualización la instala en su próxima ejecución; «Buscar actualizaciones ahora» la inicia en un plazo de 5 minutos.",
  "updates.check_now.same": "Este sitio usa la versión más nueva de {branch} (commit {commit}).",
  "updates.check_now.unknown":
    "La versión más nueva de {branch} es el commit {commit}. La tarea de actualización aún no se ha ejecutado, así que no se sabe qué versión usa este sitio.",
  "updates.check_now.github_unreachable":
    "No se pudo conectar con GitHub. Intente de nuevo en un minuto.",
  "updates.check_now.github_rate_limited":
    "GitHub está rechazando las solicitudes de este servidor en este momento. Intente de nuevo más tarde.",
  "updates.check_now.branch_not_found":
    "GitHub no tiene la rama {branch} en el origen de las actualizaciones.",
  "updates.check_now.bad_answer":
    "La respuesta de GitHub no era una versión. Intente de nuevo más tarde.",
  "updates.check_now.checking":
    "Otra persona está consultando a GitHub en este momento. Vuelva a preguntar en un momento para ver la respuesta.",
  "frame.nav.work_stages": "Etapas de trabajo",
  "stages.none": "sin etapa",
  "stages.kind.object": "Objetos",
  "stages.kind.archival_unit": "Unidades archivísticas",
  "stages.kind.digital_asset": "Archivos",
  "stages.kind.agent": "Personas y organizaciones",
  "stages.kind.place": "Lugares",
  "stages.kind.event": "Eventos",
  "stages.refused": "No puede hacer ese cambio.",
  "stages.changed":
    "Otra persona cambió esto después de que usted lo abrió. Recargue e intente de nuevo.",
  "stages.panel_title": "Etapa de trabajo",
  "stages.panel_lead":
    "En qué punto del trabajo está este registro ({set}). Las etapas van junto al estado de publicación y nunca publican, retiran ni envían un registro a revisión. Solo para el personal.",
  "stages.not_in_stage": "Todavía no está en ninguna etapa.",
  "stages.in_stage": "En «{stage}» desde {when}.",
  "stages.note_label": "Nota sobre el cambio (opcional)",
  "stages.note_help": "Se guarda en el historial de etapas; solo para el personal.",
  "stages.moves": "Cambios que puede hacer",
  "stages.move_to": "Pasar a {stage}",
  "stages.leave": "Sacar de las etapas",
  "stages.no_moves": "No puede sacar este registro de su etapa.",
  "stages.moved": "Se pasó a «{stage}».",
  "stages.left": "Se sacó de las etapas.",
  "stages.checks_failed": "El registro aún no puede avanzar. Primero complete lo siguiente:",
  "stages.checks_list": "Lo que requiere el cambio",
  "stages.check_field": "{field}: necesita un valor",
  "stages.check_image": "Una imagen adjunta al registro",
  "stages.field_title": "Título",
  "stages.history": "Últimos cambios",
  "stages.history_line": "{from} → {to}, {who}, {when}.",
  "stages.you": "usted",
  "stages.someone": "alguien",
  "stages.settings_tab": "Etapas de trabajo",
  "stages.settings_title": "Etapas de trabajo",
  "stages.settings_lead":
    "Sus propios pasos para un tipo de registro, como Requiere fotografía → Fotografiado → Catalogado → Corregido. Cada etapa puede indicar los roles que hacen avanzar un registro, los campos que deben completarse y si antes debe adjuntarse una imagen. Las etapas van junto a los estados de publicación (borrador, revisión, publicado) y nunca los reemplazan.",
  "stages.settings_none": "Todavía no hay grupos de etapas.",
  "stages.applies_to_kind": "({kind})",
  "stages.applies_to_type": "({kind}, tipo de registro {type})",
  "stages.edit.add_set": "Agregar un grupo de etapas",
  "stages.edit.new_title": "Un nuevo grupo de etapas",
  "stages.edit.change_title": "Cambiar {set}",
  "stages.edit.change_named": "Cambiar {set}",
  "stages.edit.label": "Nombre",
  "stages.edit.kind": "Para registros de este tipo",
  "stages.edit.record_type": "Solo este tipo de registro (opcional)",
  "stages.edit.record_type_help":
    "La clave de un tipo de registro. Los registros de ese tipo usan este grupo en lugar del de toda la clase.",
  "stages.edit.stage_n": "Etapa {n}",
  "stages.edit.stage_label": "Nombre de la etapa",
  "stages.edit.stage_key": "Clave (opcional)",
  "stages.edit.stage_key_help":
    "Letras minúsculas, dígitos y _; si se deja en blanco, se crea a partir del nombre. Nunca cambia.",
  "stages.edit.key_kept": "Clave: {key} (se conserva aunque cambie el nombre)",
  "stages.edit.movers": "Roles que pueden hacer avanzar un registro",
  "stages.edit.movers_help":
    "Claves de rol separadas por comas: site_manager, cataloger, reviewer, read_only, scanner, donor_relations o la clave de un rol personalizado. Vacío: cualquiera que pueda editar el registro.",
  "stages.edit.required": "Campos que deben completarse primero",
  "stages.edit.required_help":
    "Claves de campo separadas por comas, como title, date, description.",
  "stages.edit.needs_image": "Primero debe adjuntarse una imagen",
  "stages.edit.note": "Nota para quienes hacen el trabajo (opcional)",
  "stages.edit.up": "Subir",
  "stages.edit.down": "Bajar",
  "stages.edit.remove": "Quitar",
  "stages.edit.up_named": "Subir la etapa {n}",
  "stages.edit.down_named": "Bajar la etapa {n}",
  "stages.edit.remove_named": "Quitar la etapa {n}",
  "stages.edit.add_stage": "Agregar una etapa",
  "stages.edit.removed_note":
    "Los registros de una etapa que quite se quedan donde están hasta que alguien los pase a una que el grupo aún tenga.",
  "stages.edit.delete": "Eliminar el grupo de etapas",
  "stages.edit.delete_title": "¿Eliminar este grupo de etapas?",
  "stages.edit.delete_text":
    "Los registros pierden su etapa de este grupo. Se conservan su historial de etapas y su estado de publicación.",
  "stages.queue_page_title": "Etapas de trabajo",
  "stages.queue_page_lead":
    "Cuántos registros esperan en cada etapa y cuáles le esperan a usted. Abra un registro para hacerlo avanzar.",
  "stages.queue_no_sets":
    "Todavía no hay grupos de etapas. Un administrador del sistema los agrega en Configuración del sistema.",
  "stages.counts_caption": "{set} ({kind})",
  "stages.stage": "Etapa",
  "stages.waiting": "Registros",
  "stages.queue_title": "Cola: {set}",
  "stages.queue_set": "Grupo de etapas",
  "stages.queue_stage": "Etapa",
  "stages.queue_all": "Todas las etapas",
  "stages.queue_mine": "Me esperan a mí",
  "stages.queue_empty": "No hay nada esperando aquí.",
  "stages.queue_line": "{stage}, desde {when}",
  "stages.queue_more": "Mostrar más",
  "stages.batch_title": "Pasar a etapa",
  "stages.batch_lead":
    "Pasa todos los registros de este conjunto a una etapa, igual que en la página de cada registro: se aplican los roles y las comprobaciones de la etapa, y los registros que ya están ahí quedan como están.",
  "stages.batch_to": "Etapa",
  "stages.batch_run": "{count, plural, one {Mover # registro} other {Mover # registros}}",
  "stages.batch_moved":
    "{count, plural, =0 {No se movió ningún registro.} one {Se movió # registro.} other {Se movieron # registros.}}",
  "stages.batch_hidden":
    "{count, plural, one {Se dejó sin cambios # registro que usted no puede ver.} other {Se dejaron sin cambios # registros que usted no puede ver.}}",
  "stages.batch_refused": "No movidos",
  "stages.batch_refused_line": "{title}: {why}",
  "phototags.title": "Personas en las fotos",
  "phototags.lead":
    "Quién aparece en cada imagen: un recuadro sobre la imagen vinculado a un registro de persona, un nombre o marcado como sin identificar. Es público en la página del objeto, salvo que sea solo para el personal.",
  "phototags.file": "Imagen",
  "phototags.file_label": "{asset}: {file}",
  "phototags.picture_alt": "{asset}, con sus etiquetas delineadas",
  "phototags.none": "Todavía no se ha etiquetado a nadie en esta imagen.",
  "phototags.list": "Personas etiquetadas en esta imagen",
  "phototags.hidden_person": "alguien que usted no puede ver",
  "phototags.unidentified": "Sin identificar",
  "phototags.on_page": "en la página {page}",
  "phototags.add": "Etiquetar a una persona",
  "phototags.add_title": "Etiquetar a una persona",
  "phototags.change_title": "Cambiar la etiqueta de {name}",
  "phototags.change_named": "Cambiar la etiqueta de {name}",
  "phototags.remove": "Quitar",
  "phototags.remove_named": "Quitar la etiqueta de {name}",
  "phototags.remove_title": "¿Quitar esta etiqueta?",
  "phototags.remove_text":
    "El recuadro y el nombre {name} se quitan de la imagen. El cambio se conserva en el historial de etiquetas.",
  "phototags.draw_help":
    "Arrastre sobre la imagen para dibujar el recuadro o escríbalo abajo en porcentajes de la imagen.",
  "phototags.pdf_help": "Escriba la página y el recuadro en porcentajes de la página.",
  "phototags.page": "Página",
  "phototags.box_x": "Desde la izquierda (%)",
  "phototags.box_y": "Desde arriba (%)",
  "phototags.box_w": "Ancho (%)",
  "phototags.box_h": "Alto (%)",
  "phototags.who": "¿Quién es?",
  "phototags.from_message": "de un mensaje del público",
  "phototags.who_person": "Un registro de persona",
  "phototags.who_name": "Un nombre (aún sin registro)",
  "phototags.who_unidentified": "Aún no se sabe",
  "phototags.person": "Persona, familia u organización",
  "phototags.name": "Nombre",
  "phototags.note": "Nota (opcional)",
  "phototags.note_public_help":
    "Se muestra al público para ayudar a reconocer a la persona, como «hombre, segundo desde la izquierda».",
  "phototags.note_staff_help": "Solo para el personal: una fuente o una duda.",
  "phototags.staff_only": "Solo para el personal (una persona viva o a pedido de una familia)",
  "phototags.bad_box":
    "Dibuje el recuadro o escriba cuatro porcentajes que quepan dentro de la imagen.",
  "phototags.bad_page": "Escriba la página como un número entero a partir de 1.",
  "phototags.no_person": "Busque a la persona y elíjala, o escriba un nombre en su lugar.",
  "phototags.no_name": "Escriba el nombre.",
  "phototags.history": "Últimos cambios de etiquetas",
  "phototags.history_line": "{action} por {who}, {when}",
  "phototags.action.added": "Etiqueta agregada",
  "phototags.action.changed": "Etiqueta cambiada",
  "phototags.action.removed": "Etiqueta quitada",
  "frame.nav.photo_tagging": "Etiquetado de fotos",
  "phototags.work_title": "Etiquetado de fotos",
  "phototags.work_lead":
    "Fotos con personas aún sin nombrar y personas que aún no tienen foto. Abra un registro para etiquetarlo.",
  "phototags.work_unidentified": "Fotos con personas aún sin identificar",
  "phototags.work_unidentified_none": "Ninguna foto tiene una persona sin identificar.",
  "phototags.work_count": "{count, plural, one {# sin identificar} other {# sin identificar}}",
  "phototags.work_people": "Personas sin foto",
  "phototags.work_people_none": "Todos están etiquetados en alguna foto.",
  "books.lookup_title": "Buscar este libro",
  "books.lookup_lead":
    "Complete el formulario desde Open Library o la Biblioteca del Congreso. Solo se envía el ISBN o el título que usted escriba. Nada se guarda hasta que usted guarde.",
  "books.lookup_source": "Dónde buscar",
  "books.lookup_source.openlibrary": "Open Library",
  "books.lookup_source.loc": "Biblioteca del Congreso",
  "books.lookup_isbn": "ISBN",
  "books.lookup_by_isbn": "Buscar el ISBN",
  "books.lookup_words": "Palabras del título",
  "books.lookup_by_title": "Buscar por título",
  "books.lookup_results": "Libros encontrados",
  "books.lookup_result": "{title} — {authors} {year}",
  "books.lookup_choose": "Usar este",
  "books.lookup_none":
    "No se encontraron libros. Pruebe con menos palabras o escriba los datos usted.",
  "books.lookup_found": "Lo que encontró la búsqueda",
  "books.lookup_replace": "Reemplazar lo que ya está completado",
  "books.lookup_fill": "Completar el formulario",
  "books.lookup_filled": "El formulario está completado. Revíselo y luego guarde.",
  "books.lookup_not_found":
    "No se encontró allí ningún libro con ese ISBN. Pruebe el otro lugar de búsqueda o escriba los datos usted.",
  "books.lookup_invalid": "Ese no es un ISBN válido. Revise sus dígitos.",
  "books.lookup_unavailable":
    "No se puede acceder a la búsqueda en este momento. Escriba los datos usted o intente de nuevo más tarde.",
  "books.import_nav": "Importar libros (MARC)",
  "books.import_title": "Importar libros desde un archivo MARC",
  "books.import_lead":
    "Cree registros de libros en borrador a partir del archivo MARC de una biblioteca (MARCXML o .mrc, UTF-8, hasta 4 MB). Primero se revisa el archivo; no se publica nada.",
  "books.import_no_template":
    "Todavía no hay una plantilla para objetos. Un administrador del sistema agrega primero la plantilla de libro de biblioteca (MARC 21).",
  "books.import_template": "Formulario para los libros",
  "books.import_type": "Tipo de registro (opcional)",
  "books.import_no_type": "Ninguno",
  "books.import_choose": "Elegir el archivo MARC",
  "books.import_check": "Revisar el archivo",
  "books.import_plan_title": "Lo que crearía la importación",
  "books.import_plan_counts":
    "{create, plural, one {Se crearía # libro} other {Se crearían # libros}}; {refused, plural, =0 {ninguno rechazado} one {# registro rechazado} other {# registros rechazados}}.",
  "books.import_row_create": "{title}",
  "books.import_row_refused": "Registro {n}: rechazado.",
  "books.import_more":
    "{count, plural, one {No se muestra # registro más.} other {No se muestran # registros más.}}",
  "books.import_run":
    "{count, plural, one {Importar # libro como borrador} other {Importar # libros como borradores}}",
  "books.import_done":
    "{count, plural, =0 {No se creó ningún libro} one {Se creó # libro} other {Se crearon # libros}}",
  "books.import_done_list": "Registros creados",
  "books.import_row_made": "Registro {n}: creado",
  "books.import_row_failed": "Registro {n}: no se creó. {why}",
  "books.import_too_big": "El archivo supera los 4 MB. Divídalo en archivos más pequeños.",
  "labels.kind": "Tipo de etiqueta",
  "labels.kind_usual": "Número de ID, título y lugar",
  "labels.kind_spine": "Etiquetas de lomo: la signatura topográfica, línea por línea",
  "labels.kind_pocket": "Etiquetas de bolsillo: signatura topográfica, título, autor y ejemplar",
  "labels.from_set_title": "Etiquetas para un conjunto guardado",
  "labels.from_set_site": "Sitio",
  "labels.from_set_choose": "Conjunto guardado",
  "labels.from_set_none": "Todavía no tiene conjuntos guardados en este sitio.",
  "labels.set_download": "Descargar las etiquetas del conjunto (PDF)",
  "labels.set_title": "Imprimir etiquetas de los registros de este conjunto",
  "protocols.title": "Protocolos culturales",
  "protocols.help":
    "Quién puede ver un registro sujeto a un protocolo: cualquiera, los grupos de visitantes del sitio o solo los grupos que usted indique, y, si lo desea, solo en cierta época del año. Un protocolo abarca el registro, todo lo archivado debajo de él y sus digitalizaciones, en todos los sitios donde se muestre.",
  "protocols.no_visitors_yet":
    "Los visitantes aún no pueden iniciar sesión, así que un registro sujeto a un protocolo que no sea abierto, o fuera de su época del año, no se muestra a nadie en el sitio público. Allí aparece como «página no encontrada», y también en la búsqueda, OAI-PMH y el mapa del sitio.",
  "protocols.none": "Este sitio todavía no tiene protocolos culturales.",
  "protocols.records": "Registros sujetos a él: {count}",
  "protocols.season_shown": "solo del {from} al {to}",
  "protocols.access.open": "Abierto",
  "protocols.access.open.help": "Cualquiera puede verlo (dentro de su época del año, si la tiene).",
  "protocols.access.group": "Los grupos del sitio",
  "protocols.access.group.help":
    "Solo visitantes con sesión iniciada que pertenezcan a cualquiera de los grupos de visitantes de este sitio.",
  "protocols.access.strict": "Solo grupos indicados",
  "protocols.access.strict.help":
    "Solo visitantes con sesión iniciada que pertenezcan a uno de los grupos que usted elija.",
  "protocols.who": "Quién puede ver los registros sujetos a él",
  "protocols.strict_groups": "Los grupos que pueden verlos",
  "protocols.strict_no_groups": "Primero cree arriba un grupo de visitantes.",
  "protocols.season": "Época del año (opcional)",
  "protocols.season_help":
    "Fuera de estos días nadie ve los registros públicamente, sea quien sea. Se incluyen ambos días; la época puede pasar de un año al siguiente. Deje ambos vacíos para todo el año.",
  "protocols.season_from": "Desde",
  "protocols.season_to": "Hasta",
  "protocols.season_format": "Mes y día, como 03-21.",
  "protocols.add": "Agregar un protocolo cultural",
  "protocols.change": "Cambiar el protocolo",
  "protocols.add_button": "Agregar protocolo",
  "protocols.saved": "Guardado. El sitio público lo aplica de inmediato.",
  "protocols.removed": "Quitado.",
  "protocols.name": "Nombre",
  "protocols.description": "Descripción (opcional)",
  "protocols.edit": "Cambiar",
  "protocols.edit_named": "Cambiar {name}",
  "protocols.remove": "Quitar",
  "protocols.remove_named": "Quitar {name}",
  "protocols.save": "Guardar cambios",
  "protocols.cancel": "Cancelar",
  "protocols.groups.title": "Grupos de visitantes",
  "protocols.groups.help":
    "Grupos de visitantes del público, como una familia, una comunidad o tribu, miembros o investigadores que usted apruebe. Los miembros son visitantes, nunca personal: pertenecer a un grupo no da ningún permiso en Oculus.",
  "protocols.groups.none": "Este sitio todavía no tiene grupos de visitantes.",
  "protocols.groups.used": "Protocolos que lo nombran: {count}",
  "protocols.groups.kind": "Tipo de grupo",
  "protocols.groups.add": "Agregar un grupo de visitantes",
  "protocols.groups.change": "Cambiar el grupo",
  "protocols.groups.add_button": "Agregar grupo",
  "protocols.groups.saved": "Guardado.",
  "protocols.groups.removed": "Quitado.",
  "protocols.kind.family": "Familia",
  "protocols.kind.community": "Comunidad o tribu",
  "protocols.kind.members": "Miembros",
  "protocols.kind.researchers": "Investigadores aprobados",
  "protocols.kind.other": "Otro",
  "protocols.record.title": "Protocolo cultural",
  "protocols.record.help":
    "Someta este registro a uno de los protocolos culturales de su sitio: así, el registro, todo lo archivado debajo de él y sus digitalizaciones se muestran al público solo como lo permita el protocolo.",
  "protocols.record.none": "No está sujeto a un protocolo cultural.",
  "protocols.record.under": "Sujeto a «{name}» ({access}) desde {when}.",
  "protocols.record.from_above":
    "Un registro superior a este, o aquel del que es una digitalización, también podría estar sujeto a un protocolo: ese también lo abarca.",
  "protocols.record.choose": "Protocolo",
  "protocols.record.choose_none": "Elija un protocolo",
  "protocols.record.put": "Someter a este protocolo",
  "protocols.record.change": "Cambiar a este protocolo",
  "protocols.record.take_off": "Quitar el protocolo",
  "protocols.record.publisher_only":
    "Solo quien puede publicarlo puede cambiar o quitar su protocolo.",
  "protocols.record.no_protocols":
    "Su sitio no tiene protocolos culturales. Un administrador del sitio los crea en Configuración del sitio.",
  "protocols.record.done": "Guardado. El sitio público lo aplica de inmediato.",
  "protocols.record.unreadable": "No se pudo cargar su protocolo cultural. {problem}",
  "protocols.visitors_on":
    "Los visitantes con sesión iniciada que estén en los grupos correctos ven un registro sujeto a un protocolo no abierto en su propia página y en su lista de elementos compartidos. Para los demás es «página no encontrada», y queda fuera de la búsqueda, OAI-PMH y el mapa del sitio.",
  "visitors.title": "Inicio de sesión de visitantes",
  "visitors.help":
    "Permita que los miembros de los grupos de visitantes de este sitio inicien sesión en el sitio público con su dirección de correo y un código enviado por correo, para ver lo que se comparte con sus grupos. Cualquier otra persona también puede iniciar sesión para guardar sus propios favoritos y listas, que el personal no puede ver. Los visitantes nunca obtienen acceso de personal.",
  "visitors.on": "Los visitantes pueden iniciar sesión.",
  "visitors.off": "Los visitantes no pueden iniciar sesión.",
  "visitors.turn_on": "Permitir que los visitantes inicien sesión",
  "visitors.turn_off": "Impedir que los visitantes inicien sesión",
  "visitors.turn_off_help":
    "Al impedirlo se cierra la sesión de todos los visitantes. Los grupos y sus miembros se conservan.",
  "visitors.no_email":
    "Este servidor aún no puede enviar correos, así que ningún visitante puede recibir un código. Un administrador del sistema configura el correo.",
  "visitors.members": "Miembros",
  "visitors.members_of": "Miembros de {name}",
  "visitors.hide_members": "Ocultar los miembros de {name}",
  "visitors.none": "Este grupo todavía no tiene miembros.",
  "visitors.steward": "Custodio",
  "visitors.make_steward": "Nombrar custodio a {email}",
  "visitors.end_steward": "Quitar a {email} como custodio",
  "visitors.remove": "Quitar a {email}",
  "visitors.email": "Dirección de correo de un nuevo miembro",
  "visitors.email_help":
    "Con esta dirección inicia sesión en el sitio público. Un custodio puede agregar y quitar miembros allí.",
  "visitors.add": "Agregar miembro",
  "visitors.saved": "Guardado. Cuenta a partir de la siguiente página que abra el miembro.",
  "audit.cultural_protocol.provider_saved":
    "Guardó los datos de {name} de la organización para el inicio de sesión de visitantes",
  "audit.cultural_protocol.provider_removed":
    "Quitó los datos de {name} de la organización para el inicio de sesión de visitantes",
  "audit.cultural_protocol.provider_on":
    "Permitió que los visitantes inicien sesión con {name} en {site}",
  "audit.cultural_protocol.provider_off":
    "Impidió que los visitantes inicien sesión con {name} en {site}",
  "audit.cultural_protocol.sign_in_on": "Permitió que los visitantes inicien sesión en {site}",
  "audit.cultural_protocol.sign_in_off": "Impidió que los visitantes inicien sesión en {site}",
  "audit.cultural_protocol.member_added":
    "Agregó un miembro al grupo de visitantes «{name}» en {site}",
  "audit.cultural_protocol.member_removed":
    "Sacó a un miembro del grupo de visitantes «{name}» en {site}",
  "audit.cultural_protocol.steward_made":
    "Nombró a un miembro custodio del grupo de visitantes «{name}» en {site}",
  "audit.cultural_protocol.steward_ended":
    "Quitó a un miembro como custodio del grupo de visitantes «{name}» en {site}",
  "audit.a_site": "un sitio",
  "audit.cultural_protocol.group_made": "Creó el grupo de visitantes «{name}» en {site}",
  "audit.cultural_protocol.group_changed": "Cambió el grupo de visitantes «{name}» en {site}",
  "audit.cultural_protocol.group_removed": "Quitó el grupo de visitantes «{name}» de {site}",
  "audit.cultural_protocol.protocol_made": "Creó el protocolo cultural «{name}» en {site}",
  "audit.cultural_protocol.protocol_changed": "Cambió el protocolo cultural «{name}» en {site}",
  "audit.cultural_protocol.protocol_removed": "Quitó el protocolo cultural «{name}» de {site}",
  "audit.cultural_protocol.record_set": "Sometió {record} al protocolo cultural «{name}»",
  "audit.owner_sign_in_saved":
    "Guardó en el servidor el inicio de sesión del propietario de la base de datos, para actualizaciones",
  "audit.owner_sign_in_used":
    "Pidió una actualización de la base de datos que usa el inicio de sesión guardado del propietario de la base de datos",
  "audit.owner_sign_in_forgotten":
    "Olvidó el inicio de sesión guardado del propietario de la base de datos",
  "audit.owner_sign_in_forgotten_automatic":
    "Olvidó el inicio de sesión guardado del propietario de la base de datos, porque la base de datos lo rechazó",
  "audit.record_labels.set":
    "Definió las etiquetas TK y BC de {record}: ahora {count, plural, one {# etiqueta o aviso} other {# etiquetas y avisos}}",
  "audit.record_labels.cleared": "Quitó de {record} todas las etiquetas y avisos TK y BC",
  "audit.cultural_protocol.record_cleared": "Quitó a {record} del protocolo cultural «{name}»",
  "submissions.draft.open": "Crear un registro en borrador",
  "submissions.draft.title": "Crear un registro en borrador a partir de este envío",
  "submissions.draft.help":
    "Un nuevo registro en borrador con las respuestas de este envío en los campos que usted elija. El nombre, el correo y el teléfono del remitente van solo a campos para el personal. Nada se publica hasta que alguien lo revise y lo publique.",
  "submissions.draft.kind": "Tipo de registro",
  "submissions.draft.kind.object": "Objeto",
  "submissions.draft.kind.archival_unit": "Unidad archivística",
  "submissions.draft.kind.event": "Evento",
  "submissions.draft.level": "Nivel",
  "submissions.draft.level.fonds": "Fondo",
  "submissions.draft.level.series": "Serie",
  "submissions.draft.level.collection": "Colección",
  "submissions.draft.level.file": "Expediente",
  "submissions.draft.level.item": "Objeto",
  "submissions.draft.template": "Plantilla",
  "submissions.draft.template_choose": "Elija una plantilla",
  "submissions.draft.record_title": "Título (opcional)",
  "submissions.draft.record_title_help":
    "Si se deja vacío, la primera línea de lo que ofrecieron o preguntaron.",
  "submissions.draft.fields": "Qué respuesta va en qué campo",
  "submissions.draft.no_fields":
    "Esta plantilla no tiene ningún campo de texto, texto largo, correo o teléfono donde poner una respuesta.",
  "submissions.draft.staff_only": "solo para el personal",
  "submissions.draft.nothing": "Nada",
  "submissions.draft.make": "Crear el registro en borrador",
  "submissions.draft.cancel": "Cancelar",
  "submissions.draft.made": "Se creó el registro en borrador. Ábralo abajo para terminarlo.",
  "submissions.draft.records": "Registros creados a partir de él:",
  "submissions.draft.record_n": "borrador {n}",
  "import.running_elsewhere":
    "Hay una importación en curso en otro de los servidores de esta instalación. Espere a que termine e intente de nuevo.",
  "import.lock_lost":
    "Detenida: se perdió la conexión con la base de datos, así que podría haber comenzado otra importación. Ejecútela de nuevo para continuar.",
  "omeka_import.folder_in_files":
    "No se puede usar la importación: OCULUS_OMEKA_DIR indica una carpeta dentro de la carpeta de archivos, o una que la contiene. Quien administra el servidor elige una carpeta propia, mueve lo que hay en ella y luego reinicia Oculus.",
  "omeka_import.tab": "Importar desde Omeka S",
  "omeka_import.title": "Importar desde Omeka S",
  "omeka_import.lead":
    "Trae un archivo de Omeka S: los objetos como registros, los conjuntos de objetos como colecciones y los archivos multimedia con sus datos. Los sitios, las páginas y las cuentas no se traen. Primero lea el sitio de Omeka, revise la correspondencia y la prueba, y luego importe. Al volver a ejecutar la importación se actualiza lo que cambió y nunca se crea un registro dos veces.",
  "omeka_import.loading": "Cargando…",
  "omeka_import.not_permitted":
    "Solo los administradores del sistema pueden importar desde Omeka S.",
  "omeka_import.not_configured":
    "La importación no está configurada en este servidor. Quien lo administra define OCULUS_OMEKA_DIR como una carpeta con espacio para los archivos de Omeka (varios gigabytes para un archivo grande) y luego reinicia Oculus.",
  "omeka_import.read.title": "1. Leer el sitio de Omeka",
  "omeka_import.read.lead":
    "Oculus lee la API de Omeka S página por página, despacio, y descarga cada original. Todavía no se agrega nada a Oculus. Use una clave de un usuario de Omeka que solo pueda leer; se usa para esta lectura y nunca se conserva.",
  "omeka_import.read.address": "La dirección del sitio de Omeka S",
  "omeka_import.read.key_identity": "Identidad de la clave de API",
  "omeka_import.read.key_credential": "Credencial de la clave de API",
  "omeka_import.read.key_help": "Deje ambos vacíos para leer solo lo que ve el público.",
  "omeka_import.read.private": "Esta es una instalación de prueba en una dirección privada o local",
  "omeka_import.read.start": "Leer el sitio de Omeka",
  "omeka_import.read.resume": "Continuar la lectura",
  "omeka_import.read.again": "Leer de nuevo",
  "omeka_import.upload.title": "O suba una exportación sin conexión",
  "omeka_import.upload.lead":
    "Para un alojamiento que bloquea la API de Omeka: un archivo ZIP de una carpeta de instantánea (snapshot.json, las carpetas de páginas y los archivos), de 16 GB como máximo. Oculus revisa todo antes de usar cualquier parte.",
  "omeka_import.upload.choose": "Elegir un archivo ZIP",
  "omeka_import.upload.none": "No se eligió ningún archivo.",
  "omeka_import.upload.chosen": "Elegido: {name}",
  "omeka_import.upload.replace": "Usarlo en lugar de lo leído antes",
  "omeka_import.upload.start": "Subir la exportación",
  "omeka_import.upload.sending": "Enviando… {percent}%",
  "omeka_import.upload.stopped": "Detenido. No se conservó nada.",
  "omeka_import.upload.not_zip":
    "El archivo no es un ZIP que Oculus pueda leer, o está dañado. Créelo de nuevo.",
  "omeka_import.upload.unsupported_zip":
    "El archivo ZIP está protegido con contraseña, dividido en partes o comprimido de una forma inusual. Cree un archivo ZIP normal.",
  "omeka_import.upload.unsafe_zip":
    "El archivo ZIP contiene enlaces o nombres que salen de su carpeta, así que no se usó nada.",
  "omeka_import.upload.too_many_files":
    "El archivo ZIP contiene más archivos de los que admite una importación.",
  "omeka_import.upload.too_large": "La exportación es más grande de lo que admite Oculus.",
  "omeka_import.upload.not_a_snapshot":
    "El archivo ZIP no tiene un snapshot.json que Oculus pueda leer. Comprima la carpeta de instantánea completa.",
  "omeka_import.upload.unexpected_file":
    "El archivo ZIP contiene archivos que no son parte de una instantánea. Comprima solo la carpeta de instantánea.",
  "omeka_import.upload.incomplete":
    "Falta en el archivo ZIP algo que la exportación enumera, o no coincide con la lista. Comprima de nuevo la carpeta completa.",
  "omeka_import.upload.disk_full":
    "El servidor no tiene suficiente espacio libre en disco para la exportación.",
  "omeka_import.upload.not_whole": "El archivo no llegó completo. Intente de nuevo.",
  "omeka_import.upload.exists":
    "Ya hay una instantánea. Marque la casilla para usar esta exportación en su lugar.",
  "omeka_import.snapshot.none": "Todavía no se ha leído nada.",
  "omeka_import.snapshot.from": "Leído de {source}",
  "omeka_import.snapshot.finished": "Terminado {when}.",
  "omeka_import.snapshot.unfinished": "Sin terminar: continúe la lectura para leer el resto.",
  "omeka_import.snapshot.counts":
    "{items, number} objetos, {sets, number} conjuntos de objetos, {media, number} elementos multimedia, {files, number} archivos descargados",
  "omeka_import.snapshot.problems":
    "{count, plural, one {No se pudo leer # cosa} other {No se pudieron leer # cosas}} (como un archivo que Omeka perdió); el informe las enumera.",
  "omeka_import.job.read": "Leyendo el sitio de Omeka",
  "omeka_import.job.import": "Importando",
  "omeka_import.job.upload": "Recibiendo la exportación sin conexión",
  "omeka_import.job.receiving": "recibiendo el archivo",
  "omeka_import.job.progress": "{done, number} de {total, number}",
  "omeka_import.job.steps": "{done, number} pasos hasta ahora",
  "omeka_import.job.stop": "Detener",
  "omeka_import.job.stopping": "Deteniendo…",
  "omeka_import.job.done": "Listo.",
  "omeka_import.job.stopped": "Detenido. Inícielo de nuevo para continuar donde se detuvo.",
  "omeka_import.job.failed":
    "Se detuvo antes de tiempo ({code}). Inícielo de nuevo para continuar.",
  "omeka_import.mapping.title": "2. Revisar la correspondencia",
  "omeka_import.mapping.lead":
    "A dónde va cada propiedad de Omeka: al título del registro, a sus derechos o a un campo. Una propiedad omitida no se pierde: sus valores van a las notas del personal. Cambie abajo la correspondencia si lo necesita; Oculus la verifica con la plantilla.",
  "omeka_import.mapping.property": "Propiedad de Omeka",
  "omeka_import.mapping.target": "Va a",
  "omeka_import.mapping.title_target": "el título",
  "omeka_import.mapping.rights_target": "los derechos",
  "omeka_import.mapping.field_target": "el campo {field}",
  "omeka_import.mapping.template": "Los registros usan la plantilla {template}.",
  "omeka_import.mapping.edit": "Cambiar la correspondencia",
  "omeka_import.mapping.text": "La correspondencia",
  "omeka_import.mapping.save": "Guardar la correspondencia",
  "omeka_import.mapping.saved": "Guardado.",
  "omeka_import.mapping.not_json": "La correspondencia no se puede leer como JSON.",
  "omeka_import.dry.title": "3. Prueba sin cambios",
  "omeka_import.dry.lead": "Lo que haría la importación. No se agrega nada a Oculus.",
  "omeka_import.dry.run": "Hacer una prueba",
  "omeka_import.dry.counts":
    "{items, number} registros a partir de objetos, {sets, number} colecciones a partir de conjuntos de objetos, {assets, number} archivos, {published, number} publicados y {drafts, number} borradores",
  "omeka_import.dry.unmapped":
    "Propiedades sin destino, conservadas en las notas del personal: {terms}",
  "omeka_import.dry.cannot_publish":
    "{count, plural, one {# registro público en Omeka no tiene declaración de derechos y quedará como borrador.} other {# registros públicos en Omeka no tienen declaración de derechos y quedarán como borradores.}}",
  "omeka_import.dry.rights_notes":
    "{count, plural, one {# texto de derechos se conserva} other {# textos de derechos se conservan}} como nota de derechos.",
  "omeka_import.dry.lost_files":
    "{count, plural, one {# archivo no está} other {# archivos no están}} en la instantánea (Omeka los perdió o no se pudieron descargar).",
  "omeka_import.dry.unfinished":
    "La lectura no ha terminado: esto abarca solo lo leído hasta ahora.",
  "omeka_import.dry.too_many": "Esto es más de lo que admite una importación.",
  "omeka_import.run.title": "4. Importar",
  "omeka_import.run.lead":
    "Agrega los registros al sitio en el que está trabajando, con las mismas comprobaciones que los registros creados a mano, y redirige las direcciones antiguas de Omeka de lo publicado. Puede detenerla y volver a iniciarla.",
  "omeka_import.run.start": "Importar en este sitio",
  "omeka_import.run.confirm": "Importar ahora",
  "omeka_import.run.are_you_sure":
    "Esto agrega registros al sitio en el que está trabajando. Al ejecutarlo de nuevo más adelante solo se actualiza lo que cambió.",
  "omeka_import.run.site_required": "Primero elija el sitio al que llegará el archivo.",
  "omeka_import.report.title": "La última importación",
  "omeka_import.report.summary":
    "{created, number} creados, {updated, number} actualizados, {unchanged, number} sin cambios, {files, number} archivos adjuntados, {published, number} publicados, {redirects, number} direcciones antiguas redirigidas, {failures, number} sin hacer",
  "omeka_import.report.download": "Descargar el informe",
  "omeka_import.reauth": "Para importar desde Omeka S",
  "omeka_files.open": "Desde Omeka S",
  "omeka_files.title": "Copiar archivos desde Omeka S",
  "omeka_files.lead":
    "Copia los archivos originales de un objeto de Omeka S como digitalizaciones de este objeto, cada uno revisado como cualquier archivo subido. Solo se traen los archivos. Use una clave de un usuario de Omeka que solo pueda leer; se conserva solo en esta página.",
  "omeka_files.address": "La dirección del sitio de Omeka S",
  "omeka_files.key_identity": "Identidad de la clave de API",
  "omeka_files.key_credential": "Credencial de la clave de API",
  "omeka_files.key_help": "Deje ambos vacíos para ver solo lo que ve el público.",
  "omeka_files.search": "Buscar en sus objetos",
  "omeka_files.find": "Buscar objetos",
  "omeka_files.items": "Objetos de Omeka",
  "omeka_files.no_items": "No se encontraron objetos.",
  "omeka_files.media_count":
    "{count, plural, =0 {sin archivos} one {# archivo} other {# archivos}}",
  "omeka_files.previous": "Anterior",
  "omeka_files.more": "Más",
  "omeka_files.media": "Sus archivos",
  "omeka_files.no_media": "Este objeto no tiene archivos.",
  "omeka_files.no_original": "No hay original que copiar",
  "omeka_files.rights_in_omeka": "Derechos en Omeka: {rights}",
  "omeka_files.rights_statement":
    "Usar la dirección de derechos de Omeka como declaración de derechos cuando la tenga",
  "omeka_files.rights_note":
    "De lo contrario, el texto de derechos de Omeka se conserva como nota y cada copia necesita una declaración de derechos antes de publicarse.",
  "omeka_files.copy": "{count, plural, one {Copiar # archivo} other {Copiar # archivos}}",
  "omeka_files.back": "Volver a los objetos",
  "omeka_files.too_many": "Elija como máximo 20 archivos a la vez.",
  "omeka_files.results": "Archivos copiados",
  "omeka_files.copied": "Copiado.",
  "omeka_files.not_copied": "No se copió ({code}).",
  "showings.title": "Mostrados en varios sitios",
  "showings.lead":
    "Los registros publicados de esta organización pueden mostrarse en más de uno de sus sitios. Aquí están los registros de {site} mostrados en otros sitios y los de otros sitios mostrados en {site}.",
  "showings.loading": "Cargando los registros mostrados en varios sitios…",
  "showings.not_available":
    "Solo ven estas listas quienes administran o publican todo este sitio y pueden ver todo su catálogo.",
  "showings.load_failed": "No se pudieron cargar las listas. {problem}",
  "showings.load_again": "Cargar las listas de nuevo",
  "showings.here.title": "Mostrados aquí desde otros sitios",
  "showings.here.lead":
    "Estos registros pertenecen a otros sitios. Los visitantes de {site} los ven como los ven los visitantes de su sitio de origen. Si deja de mostrar uno, solo se quita de este sitio.",
  "showings.here.none": "En este sitio no se muestra ningún registro de otros sitios.",
  "showings.here.caption": "Registros de otros sitios mostrados en este sitio",
  "showings.elsewhere.title": "Registros de este sitio mostrados en otros",
  "showings.elsewhere.lead":
    "Quienes los publican eligieron mostrarlos también en otros sitios. Para cambiar dónde se muestra uno, ábralo y use «Mostrar en estos sitios».",
  "showings.elsewhere.none": "Ningún registro de este sitio se muestra en otros sitios.",
  "showings.elsewhere.caption": "Registros de este sitio mostrados en otros sitios",
  "showings.column.title": "Título",
  "showings.column.home": "Sitio de origen",
  "showings.column.on": "Se muestra en",
  "showings.column.since": "Desde",
  "showings.column.actions": "Acciones",
  "showings.more":
    "Solo se muestran los {count} más recientes de cada lista. Abra un registro para ver todos los sitios donde se muestra.",
  "showings.stop": "Dejar de mostrar {title}",
  "showings.confirm.title": "¿Dejar de mostrar aquí este registro?",
  "showings.confirm.body":
    "{title} deja de mostrarse en {site}. Su sitio de origen, {home}, lo conserva; quienes lo publican pueden volver a mostrarlo aquí.",
  "showings.confirm.yes": "Dejar de mostrar",
  "showings.stopped": "{title} ya no se muestra en este sitio.",
  "showings.already_gone": "Ese registro ya no se mostraba aquí.",
  "settings.tab.page_text": "Texto de página",
  "settings.tab.portal": "Portal",
  "portal.settings.title": "Portal",
  "portal.settings.lead":
    "Si esta instalación ofrece un portal para varias organizaciones, este busca en los registros publicados de los sitios que se incluyan aquí, muestra junto a cada uno el nombre de esta organización y del sitio, y enlaza cada registro con su propio sitio. Solo se enumera lo que el sitio ya muestra al público.",
  "portal.settings.reauth": "Para cambiar qué sitios están en el portal",
  "portal.settings.loading": "Cargando los sitios…",
  "portal.settings.load_failed": "No se pudieron cargar los sitios. {problem}",
  "portal.settings.caption": "Los sitios de esta organización y el portal",
  "portal.settings.column.site": "Sitio",
  "portal.settings.column.state": "En el portal",
  "portal.settings.column.actions": "Acciones",
  "portal.settings.in": "Sí, desde {since}",
  "portal.settings.out": "No",
  "portal.settings.join": "Incluir {site} en el portal",
  "portal.settings.leave": "Sacar {site} del portal",
  "portal.settings.confirm.title": "¿Incluir este sitio en el portal?",
  "portal.settings.confirm.body":
    "El portal buscará en los registros publicados de {site} y mostrará junto a ellos los nombres de esta organización y del sitio. Puede sacarlo en cualquier momento.",
  "portal.settings.confirm.yes": "Incluirlo",
  "portal.settings.joined": "{site} está en el portal.",
  "portal.settings.left": "{site} ya no está en el portal.",
  "reports.source.label": "Cada fila es",
  "reports.source.records": "Un registro",
  "reports.source.events": "Un evento de un registro (procesado, reubicado, digitalizado y otros)",
  "reports.source.accessions": "Un ingreso",
  "reports.source.donors": "Un donante",
  "reports.source.loans": "Un préstamo",
  "reports.source.containers": "Un contenedor de almacenamiento",
  "reports.source.assessments": "Una evaluación vigente de este sitio",
  "reports.source.members": "Una membresía",
  "reports.source.help":
    "Cada fila se lee como se la muestra su propia pantalla: los ingresos, donantes y membresías requieren acceso a donantes, y las cantidades de dinero se muestran solo con Finanzas.",
  "reports.column.name": "Nombre",
  "reports.column.updated": "Último cambio",
  "reports.only_rows_where": "Solo las filas donde",
  "reports.rows": "{count, plural, =0 {No hay filas} one {# fila} other {# filas}}",
  "reports.rows_cut":
    "No se muestran todas las filas: la lista se detuvo en su límite, o el informe muestra como máximo 5,000 filas. Acótelo con un filtro.",
  "conservation.treatments.title": "Tratamientos de conservación",
  "conservation.treatments.none": "Todavía no hay tratamientos.",
  "conservation.status.proposed": "Propuesto",
  "conservation.status.approved": "Aprobado",
  "conservation.status.completed": "Completado",
  "conservation.status.cancelled": "Cancelado",
  "conservation.treatment.summary": "{status}: propuesto {on}",
  "conservation.treatment.approved_on": "Aprobado {on}",
  "conservation.treatment.propose": "Proponer un tratamiento",
  "conservation.treatment.proposal": "Su estado de conservación y el tratamiento propuesto",
  "conservation.treatment.proposed_on": "Día de la propuesta (AAAA-MM-DD)",
  "conservation.treatment.conservator": "Conservador",
  "conservation.treatment.started": "Inicio (AAAA-MM-DD)",
  "conservation.treatment.completed": "Finalización (AAAA-MM-DD)",
  "conservation.treatment.materials": "Materiales",
  "conservation.treatment.methods": "Métodos",
  "conservation.treatment.recommendations": "Recomendaciones de cuidado",
  "conservation.treatment.cost": "Costo",
  "conservation.treatment.cost_hidden":
    "Hay un costo registrado; solo lo ven las personas con Finanzas.",
  "conservation.treatment.note": "Nota",
  "conservation.treatment.photos":
    "{count, plural, one {# fotografía} other {# fotografías}} antes y después",
  "conservation.treatment.approve": "Aprobarlo",
  "conservation.treatment.record_work": "Registrar el trabajo",
  "conservation.treatment.save_work": "Guardar el trabajo hasta ahora",
  "conservation.treatment.complete": "Marcar como completado",
  "conservation.treatment.cancel": "Cancelar este tratamiento",
  "conservation.treatment.history": "Mostrar su historial",
  "conservation.treatment.hide_history": "Ocultar su historial",
  "conservation.treatment.version": "Versión {version}: {status}, guardada {when}",
  "conservation.currency": "Moneda (tres letras)",
  "conservation.valuations.title": "Valoraciones",
  "conservation.valuations.none": "Todavía no hay valoraciones.",
  "conservation.valuation.add": "Agregar una valoración",
  "conservation.valuation.on": "Día de la valoración (AAAA-MM-DD)",
  "conservation.valuation.valuer": "Valorado por",
  "conservation.valuation.amount": "Importe",
  "conservation.valuation.purpose": "Motivo de la valoración",
  "conservation.valuation.note": "Nota",
  "conservation.valuation.summary": "{amount}, {on}, por {valuer} ({purpose})",
  "conservation.purpose.insurance": "Seguro",
  "conservation.purpose.loan": "Préstamo",
  "conservation.purpose.acquisition": "Adquisición",
  "conservation.purpose.donation": "Donación",
  "conservation.purpose.sale": "Venta",
  "conservation.purpose.deaccession": "Baja",
  "conservation.purpose.other": "Otro",
  "conservation.policies.title": "Seguro e indemnidad",
  "conservation.policy.kind.insurance": "Seguro",
  "conservation.policy.kind.indemnity": "Indemnidad",
  "conservation.policy.summary": "{kind}: {insurer}, {number}",
  "conservation.policy.days": "Del {begins} al {ends}",
  "conservation.policy.cover": "Cobertura: {cover}",
  "insurance.title": "Seguro y valor en riesgo",
  "insurance.lead":
    "Pólizas e indemnidades, y cuánto vale la colección en el lugar donde está. Solo las ven las personas con el permiso de Finanzas, y solo para sus sitios.",
  "insurance.risk.title": "Valor en riesgo",
  "insurance.risk.lead":
    "La valoración vigente de cada objeto, sumada según dónde está almacenado ahora o la exposición que lo muestra.",
  "insurance.risk.by": "Sumar por",
  "insurance.risk.by_location": "Dónde está almacenado",
  "insurance.risk.by_exhibition": "La exposición que lo muestra",
  "insurance.risk.total":
    "En total: {total}, en {sites, plural, one {# sitio} other {# sitios}} para los que usted tiene Finanzas.",
  "insurance.risk.more":
    "Hay más objetos valorados de los que lee un total: estos totales se quedan cortos.",
  "insurance.risk.none": "Todavía no hay objetos valorados aquí.",
  "insurance.risk.place": "Lugar",
  "insurance.risk.exhibition": "Exposición",
  "insurance.risk.records": "Objetos",
  "insurance.risk.value": "Valor",
  "insurance.risk.not_placed": "Aún sin ubicar",
  "insurance.policies.show": "Mostrar",
  "insurance.policies.all": "Todas las pólizas",
  "insurance.policies.due": "Las que vencen en los próximos 60 días",
  "insurance.policies.none": "No hay pólizas aquí.",
  "insurance.policy.new": "Agregar una póliza",
  "insurance.policy.change": "Cambiar la póliza",
  "insurance.policy.change_named": "Cambiar la póliza {number}",
  "insurance.policy.kind": "Tipo",
  "insurance.policy.insurer": "Aseguradora u organismo que otorga la indemnidad",
  "insurance.policy.number": "Número de póliza",
  "insurance.policy.begins": "Comienza (AAAA-MM-DD)",
  "insurance.policy.ends": "Vence (AAAA-MM-DD)",
  "insurance.policy.cover": "Cobertura, lo máximo que paga en total",
  "insurance.policy.records": "Objetos y unidades que nombra",
  "insurance.policy.site": "Buscar objetos en el sitio",
  "insurance.policy.add_record": "Agregar un objeto o una unidad",
  "insurance.policy.loans": "Préstamos que cubre",
  "insurance.policy.add_loan": "Agregar un préstamo",
  "insurance.policy.choose_loan": "Elija un préstamo",
  "insurance.policy.remove": "Quitar {name}",
  "insurance.policy.note": "Nota",
  "insurance.policy.save": "Guardar la póliza",
  "insurance.policy.names":
    "Nombra {records, plural, =0 {ningún objeto} one {# objeto o unidad} other {# objetos y unidades}} y {loans, plural, =0 {ningún préstamo} one {# préstamo} other {# préstamos}}.",
  "conservation.photos.none":
    "No hay imágenes de este registro para elegir como fotografías de antes y después.",
  "conservation.photos.before": "Fotografías antes del tratamiento",
  "conservation.photos.after": "Fotografías después del tratamiento",
  "insurance.policy.history": "Versiones guardadas",
  "insurance.policy.show_history": "Mostrar las versiones de {number}",
  "insurance.policy.hide_history": "Ocultar las versiones de {number}",
  "insurance.policy.version": "Versión {version}, guardada {when}: vence {ends}",
  "insurance.policy.versions_hidden":
    "{count, plural, one {# versión anterior nombra} other {# versiones anteriores nombran}} registros para los que usted no tiene Finanzas.",
  "admin.records.translated_field.title_in": "El título en {language}.",
  "admin.records.translated_field.field_in": "{field}, en {language}.",
  "admin.settings.translated_field.this_field_translates": "Este campo traduce",
  "admin.settings.translated_field.nothing": "Nada: tiene un texto propio",
  "admin.settings.translated_field.the_title": "El título",
  "admin.settings.translated_field.what_it_is_for":
    "Elija el título u otro campo de texto para guardar aquí el mismo texto en otro idioma.",
  "admin.settings.translated_field.follows_its_original":
    "La traducción la escribe una persona; nada se traduce con una máquina. Los visitantes la ven cuando leen el sitio en este idioma. Quién la ve, y las reglas de cuándo se muestra, son las del original.",
  "admin.settings.translated_field.language": "Idioma",
  "admin.settings.translations.tab": "Idiomas",
  "admin.settings.translations.title": "Las palabras de Oculus en otros idiomas",
  "admin.settings.translations.lead":
    "Una persona que domine un idioma puede traducir las palabras de Oculus o corregirlas. Descargue el archivo, pídale que lo complete, compruébelo aquí y acepte cada texto con el que esté de acuerdo. Nada cambia en Oculus hasta que una actualización traiga los textos aceptados.",
  "admin.settings.translations.words_not_fetched":
    "No se pudieron leer las palabras en este momento. Compruebe su conexión e inténtelo de nuevo.",
  "admin.settings.translations.get_a_file": "Obtener un archivo para completar",
  "admin.settings.translations.language": "Idioma",
  "admin.settings.translations.counting": "Contando lo que está hecho…",
  "admin.settings.translations.done_so_far":
    "{language}: {done, number} de {all, number} textos hasta ahora.",
  "admin.settings.translations.how_to_fill_it_in":
    "El archivo es de texto sin formato. En cada entrada, el traductor lee «english» y escribe la traducción en «text». Las palabras entre llaves, como '{'name'}', se dejan como están.",
  "admin.settings.translations.download": "Descargar el archivo de {language}",
  "admin.settings.translations.check_a_file": "Comprobar un archivo recibido",
  "admin.settings.translations.check_lead":
    "El archivo se lee solo en este navegador. No se envía a ninguna parte ni se guarda.",
  "admin.settings.translations.file": "Archivo de traducciones (.json)",
  "admin.settings.translations.working": "Trabajando…",
  "admin.settings.translations.too_large": "El archivo es demasiado grande.",
  "admin.settings.translations.result_of": "Lo que contiene {name}",
  "admin.settings.translations.not_read": "Este archivo no se puede usar.",
  "admin.settings.translations.summary":
    "{language}: {changes, plural, =0 {ningún texto nuevo o cambiado} one {# texto nuevo o cambiado} other {# textos nuevos o cambiados}}, {refused, number} rechazados, {untranslated, number} sin completar.",
  "admin.settings.translations.refused_texts":
    "{count, plural, one {Por qué se rechazó # texto} other {Por qué se rechazaron # textos}}",
  "admin.settings.translations.and_more": "Y {count, number} más.",
  "admin.settings.translations.read_each":
    "Lea cada texto junto al inglés y marque los que acepte.",
  "admin.settings.translations.page_of": "Página {page, number} de {pages, number}",
  "admin.settings.translations.accept_this_page": "Aceptar todos los de esta página",
  "admin.settings.translations.english": "Inglés",
  "admin.settings.translations.now": "Ahora",
  "admin.settings.translations.proposed": "Propuesto",
  "admin.settings.translations.accept_one": "Aceptar: {text}",
  "admin.settings.translations.none_yet": "(todavía ninguno)",
  "admin.settings.translations.previous": "Anterior",
  "admin.settings.translations.next": "Siguiente",
  "admin.settings.translations.not_kept":
    "Sus marcas se conservan solo mientras esta página está abierta. Descargue los textos aceptados antes de salir; para continuar más tarde, compruebe de nuevo el mismo archivo.",
  "admin.settings.translations.download_accepted":
    "{count, plural, =0 {Descargar los textos aceptados} one {Descargar # texto aceptado} other {Descargar # textos aceptados}}",
});
