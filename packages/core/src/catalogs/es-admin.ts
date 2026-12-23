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
  "admin.frame.update_notice.go_to_updates": "Ir a Actualizaciones",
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
  "admin.people.invite.1_day": "1 día",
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
  "admin.people.people_list.1_person": "1 persona",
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
});
