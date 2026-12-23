export const languages = {en:"English",es:"Español",fr:"Français",pt:"Português",zh:"简体中文"} as const;
export type Language = keyof typeof languages;
/** What the page tells the browser, so it picks the right fonts, dates and spell check. */
export const languageTag=(language:Language)=>language==="zh"?"zh-Hans":language;
/** For dates, times and amounts. Spanish follows US habits here: $57.00 and 5:24 p.m. */
export const languageLocale=(language:Language)=>language==="es"?"es-US":languageTag(language);
export function cleanLanguage(value:unknown):Language{return typeof value==="string"&&Object.hasOwn(languages,value)?value as Language:"en"}
const translations:Record<string,readonly string[]>={
  "Quoter": ["Cotizador","Tarificateur","Cotador"],
  "Writing tools": ["Herramientas de escritura","Outils de rédaction","Ferramentas de escrita"],
  "Dialer wallpaper": ["Fondo del marcador", "Fond du composeur", "Fundo do discador"],
  "Your wallpaper on this device": ["Tu fondo en este dispositivo", "Votre fond sur cet appareil", "Seu fundo neste dispositivo"],
  "Choose a photo or GIF": ["Elegir una foto o GIF", "Choisir une photo ou un GIF", "Escolher foto ou GIF"],
  "Image link": ["Enlace de imagen", "Lien de l’image", "Link da imagem"],
  "Plain background": ["Fondo liso", "Fond uni", "Fundo liso"],
  "Use workspace default": ["Usar el fondo del equipo", "Utiliser le fond de l’équipe", "Usar o fundo da equipe"],
  "Apply": ["Aplicar", "Appliquer", "Aplicar"],
  "Wallpaper file": ["Archivo de fondo", "Fichier du fond", "Arquivo de fundo"],
  "Wallpaper storage is unavailable on this device.": ["El almacenamiento de fondos no está disponible.", "Le stockage de fonds est indisponible.", "O armazenamento de fundos está indisponível."],
  "Could not save the wallpaper. Check this device’s storage and try again.": ["No se pudo guardar el fondo. Revisa el almacenamiento e inténtalo de nuevo.", "Impossible d’enregistrer le fond. Vérifiez le stockage et réessayez.", "Não foi possível salvar o fundo. Verifique o armazenamento e tente novamente."],
  "Choose a JPG, PNG, WebP, GIF or AVIF up to 15 MB.": ["Elige un JPG, PNG, WebP, GIF o AVIF de hasta 15 MB.", "Choisissez un JPG, PNG, WebP, GIF ou AVIF de 15 Mo maximum.", "Escolha um JPG, PNG, WebP, GIF ou AVIF de até 15 MB."],
  "Enter an HTTPS image address.": ["Introduce una dirección HTTPS de imagen.", "Saisissez une adresse HTTPS d’image.", "Insira um endereço HTTPS de imagem."],
  "Connected mail": ["Correo conectado", "Boîtes connectées", "Contas de e-mail"],
  "Call notes": ["Notas de llamada", "Notes d’appel", "Notas de ligação"],
  "Restore": ["Restaurar", "Restaurer", "Restaurar"],
  "Not a task": ["No es una tarea", "Ignorer cette tâche", "Não é uma tarefa"],
  "In one hour": ["En una hora", "Dans une heure", "Em uma hora"],
  "Undo": ["Deshacer","Annuler","Desfazer"],
  "deleted": ["eliminado","supprimé","excluído"],
  "Dismiss deletion message": ["Cerrar el aviso de eliminación","Fermer l’avis de suppression","Fechar o aviso de exclusão"],
  "Workspace": ["Espacio de trabajo","Espace de travail","Espaço de trabalho"],
  "Ask": ["Preguntar a","Demander à","Perguntar a"],
  "New in 24h": ["Nuevos en 24 h","Nouveaux en 24 h","Novos em 24 h"],
  "Follow-ups due": ["Seguimientos pendientes","Relances à faire","Retornos pendentes"],
  "Uncontacted": ["Sin contactar","À contacter","Sem contato"],
  "Follow-ups": ["Seguimientos","Relances","Retornos"],
  "Later": ["Más tarde","Plus tard","Mais tarde"],
  "Removed": ["Descartados","Écartés","Removidos"],
  "Review activity": ["Revisar actividad","Vérifier l’activité","Revisar atividade"],
  "Priority queue": ["Cola prioritaria","File prioritaire","Fila prioritária"],
  "Lead sources": ["Origen de los prospectos","Sources des prospects","Origem dos contatos"],
  "Import contacts": ["Importar contactos","Importer des contacts","Importar contatos"],
  "New lead": ["Nuevo prospecto","Nouveau prospect","Novo contato"],
  "open": ["abiertos","ouverts","em aberto"],
  "Your queue is clear.": ["Tu cola está vacía.","Votre file est vide.","Sua fila está vazia."],
  "Sources appear when you add a lead.": ["Las fuentes aparecen al agregar un prospecto.","Ajoutez un prospect pour voir ses sources.","Adicione um contato para ver as origens."],
  "Plan my calls": ["Planear mis llamadas","Planifier mes appels","Planejar minhas ligações"],
  "Write a follow-up": ["Redactar un seguimiento","Rédiger une relance","Escrever um retorno"],
  "Find missed chances": ["Buscar oportunidades","Repérer les occasions manquées","Encontrar oportunidades perdidas"],
  "Prepare me": ["Preparar mi llamada","Préparer mon appel","Preparar minha ligação"],
  "More actions": ["Más acciones","Autres actions","Mais ações"],
  "Workspace tools": ["Herramientas del espacio","Outils de l’espace","Ferramentas do espaço"],
"What needs me today?":["¿Qué necesita mi atención hoy?","Qu’est-ce qui demande mon attention aujourd’hui ?","O que precisa da minha atenção hoje?"],
"New message":["Nuevo mensaje","Nouveau message","Nova mensagem"],"Pinned conversations":["Conversaciones fijadas","Conversations épinglées","Conversas fixadas"],"To":["Para","À","Para"],"Contact details":["Detalles del contacto","Coordonnées","Dados do contato"],"Show more":["Ver más","Voir plus","Ver mais"],"Cancel":["Cancelar","Annuler","Cancelar"],"Done":["Listo","Terminé","Concluir"],"Pin":["Fijar","Épingler","Fixar"],"Unpin":["Desfijar","Désépingler","Desafixar"],"Wallpaper":["Fondo","Fond","Fundo"],"Conversation wallpaper":["Fondo de conversación","Fond de conversation","Fundo da conversa"],"Color":["Color","Couleur","Cor"],"Gradient":["Degradado","Dégradé","Gradiente"],"Photo":["Foto","Photo","Foto"],"Blur wallpaper":["Desenfocar fondo","Flouter le fond","Desfocar fundo"],"New messages":["Mensajes nuevos","Nouveaux messages","Novas mensagens"],"Are we still on for today?":["¿Sigue en pie lo de hoy?","Toujours bon pour aujourd’hui ?","Está de pé para hoje?"],"Yes, see you soon.":["Sí, nos vemos pronto.","Oui, à bientôt.","Sim, até logo."],"Photos":["Fotos","Photos","Fotos"],"Files":["Archivos","Fichiers","Arquivos"],"Emoji":["Emoji","Émoji","Emoji"],"Audio":["Audio","Audio","Áudio"],"Choose photos":["Elegir fotos","Choisir des photos","Escolher fotos"],"Choose files":["Elegir archivos","Choisir des fichiers","Escolher arquivos"],"Message attachments":["Adjuntos del mensaje","Pièces jointes","Anexos da mensagem"],"Collapse tray":["Contraer bandeja","Réduire le volet","Recolher painel"],"Expand tray":["Expandir bandeja","Agrandir le volet","Expandir painel"],"Insert":["Insertar","Insérer","Inserir"],
Today:["Hoy","Aujourd’hui","Hoje"],Dialer:["Marcador","Appels","Discador"],Contacts:["Contactos","Contacts","Contatos"],Messages:["Mensajes","Messages","Mensagens"],Calendar:["Calendario","Calendrier","Calendário"],Clients:["Clientes","Clients","Clientes"],Reports:["Informes","Rapports","Relatórios"],Settings:["Ajustes","Réglages","Configurações"],"Industry Tools":["Herramientas","Outils métier","Ferramentas"],
Language:["Idioma","Langue","Idioma"],"Writing language":["Idioma del mensaje","Langue du message","Idioma da mensagem"],Month:["Mes","Mois","Mês"],Week:["Semana","Semaine","Semana"],Agenda:["Agenda","Agenda","Agenda"],Create:["Crear","Créer","Criar"],"My calendar":["Mi calendario","Mon calendrier","Meu calendário"],Appointments:["Citas","Rendez-vous","Compromissos"],Payments:["Pagos","Paiements","Pagamentos"],"Show completed":["Mostrar completados","Afficher les terminés","Mostrar concluídos"],Conversations:["Conversaciones","Conversations","Conversas"],"Search clients":["Buscar clientes","Rechercher un client","Buscar clientes"],All:["Todos","Tous","Todos"],"All mail":["Todos","Tous","Todos"],Replies:["Respuestas","Réponses","Respostas"],Reply:["Respuestas","Réponses","Respostas"],"Mark a contact Interested to see them here.":["Marca un contacto como interesado para verlo aquí.","Marquez un contact comme intéressé pour le voir ici.","Marque um contato como interessado para vê-lo aqui."],Sent:["Enviados","Envoyés","Enviados"],Closed:["Cerrados","Fermés","Fechados"],"No matching clients":["Sin coincidencias","Aucun résultat","Nenhum resultado"],"No contact selected":["Selecciona un contacto","Choisissez un contact","Selecione um contato"],"Draft with AI":["Borrador con IA","Rédiger avec l’IA","Rascunho com IA"],Send:["Enviar","Envoyer","Enviar"],"Write a message…":["Escribe un mensaje…","Écrivez un message…","Escreva uma mensagem…"],"How can I help?":["¿Cómo puedo ayudarte?","Comment puis-je vous aider ?","Como posso ajudar?"],"Message Cove…":["Escribe a Cove…","Écrivez à Cove…","Escreva para Cove…"],"Use CRM notes":["Usar notas del CRM","Utiliser les notes CRM","Usar notas do CRM"]};
const columns:Partial<Record<Language,number>>={es:0,fr:1,pt:2};
/** Phrases shared by the first languages. The rest of Spanish, and all of Chinese, load from ui-text/ when chosen. */
export function translate(text:string,language:Language){const column=columns[language];return column===undefined||!Object.hasOwn(translations,text)?text:translations[text][column]??text}
