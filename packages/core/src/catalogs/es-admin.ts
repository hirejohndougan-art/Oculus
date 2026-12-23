/**
 * The admin's words in Spanish (T-139b): a DRAFT, not yet read by a fluent
 * speaker (see es.ts). Done so far: the frame, sign-in follow-ups, people
 * and roles, and the reading room. A key missing here shows in English.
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
});
