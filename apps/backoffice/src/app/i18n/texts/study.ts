import { defineTexts } from '../define';

/** Textos de l'àrea `study` del backoffice (ADR-059). */
export const study = defineTexts({
  ca: {
    title: 'Estudi i exportació',
    intro:
      "Estudi post-disseny: compara el grup intervenció, que fa servir Fisiorecuperación, amb el grup control, i en registra l'ús i les valoracions inicial i final.",
    loading: "Carregant l'estudi",
    settings: {
      title: 'Configuració',
      randomization:
        "Cada pacient que s'hi inscriu s'assigna a l'atzar al grup intervenció o al grup control. L'assignació és reproduïble: amb la mateixa llavor i els mateixos pacients surten sempre els mateixos grups, i els dos grups queden equilibrats (com a màxim un de diferència).",
      enabled: 'Mode estudi activat',
      seed: 'Llavor',
      seedHint: "Text de 4 a 100 caràcters que fixa l'assignació aleatòria.",
      seedLocked:
        "No es pot canviar perquè ja hi ha participants: l'assignació deixaria de ser reproduïble.",
      seedError: 'La llavor ha de tenir entre 4 i 100 caràcters.',
      followUpDays: 'Dies fins a la valoració final',
      followUpHint: 'Des de la inscripció (90 dies ≈ 3 mesos).',
      followUpError: 'Entre 7 i 730 dies.',
      save: 'Guardar la configuració',
      saved: "S'ha desat la configuració de l'estudi.",
    },
    groups: {
      title: 'Grups',
      total: 'Total',
    },
    group: {
      INTERVENTION: 'Intervenció',
      CONTROL: 'Control',
    },
    enroll: {
      title: 'Inscriure participants',
      disabled: 'Activa el mode estudi per poder-hi inscriure pacients.',
      noCandidates: 'Tots els pacients ja hi participen.',
      candidates: 'Pacients que encara no hi participen',
      selectAll: 'Seleccionar-los tots',
      selectNone: 'Treure la selecció',
      submit: 'Inscriure i assignar el grup ({{count}})',
      done: {
        one: "S'ha inscrit {{count}} pacient: {{intervention}} al grup intervenció i {{control}} al grup control.",
        other:
          "S'han inscrit {{count}} pacients: {{intervention}} al grup intervenció i {{control}} al grup control.",
      },
    },
    participants: {
      title: 'Participants',
      empty: 'Encara no hi ha cap participant.',
      patient: 'Pacient',
      group: 'Grup',
      enrolledAt: 'Inscripció',
      sessions: 'Sessions fetes',
      activeDays: 'Dies actius',
      messages: 'Missatges',
      initial: 'Valoració inicial',
      final: 'Valoració final',
      finalDueOn: 'Data prevista de la final',
      actions: 'Accions',
      withdraw: 'Retirar',
    },
    state: {
      DONE: 'Feta',
      PENDING: 'Pendent',
      NOT_DUE: 'Encara no toca',
    },
    withdraw: {
      title: "Retirar {{name}} de l'estudi",
      message:
        "Deixarà de comptar a l'estudi; les seves dades a Fisiorecuperación no s'esborren. Si el tornes a inscriure, el grup s'assignarà de nou.",
      confirm: 'Retirar',
      done: "{{name}} ja no participa a l'estudi.",
    },
    export: {
      title: 'Exportació seudonimitzada',
      contains:
        "Una fila per pacient amb un seudònim estable (P-…), el grup de l'estudi, la franja d'edat, les zones tractades, l'adherència i les sessions, les valoracions de les sessions, l'evolució de les valoracions clíniques (dolor, impacte en la vida diària, mobilitat i força), els qüestionaris i l'ús del xat i de les tele-consultes.",
      excludes:
        "No conté el nom, l'email, la data de naixement, cap identificador intern, cap text lliure (missatges, comentaris o notes) ni dates exactes: l'edat va per franges i els dies es compten des del dia 0 de cada participant. Sense la clau del servidor, el seudònim no permet saber de qui és cada fila.",
      audit: "Cada descàrrega queda registrada a l'auditoria.",
      csv: 'Descarregar CSV',
      json: 'Descarregar JSON',
      preparing: "Preparant l'exportació…",
      done: "S'ha descarregat {{name}}.",
    },
  },
  es: {
    title: 'Estudio y exportación',
    intro:
      'Estudio posdiseño: compara el grupo intervención, que usa Fisiorecuperación, con el grupo control, y registra su uso y las valoraciones inicial y final.',
    loading: 'Cargando el estudio',
    settings: {
      title: 'Configuración',
      randomization:
        'Cada paciente que se inscribe se asigna al azar al grupo intervención o al grupo control. La asignación es reproducible: con la misma semilla y los mismos pacientes salen siempre los mismos grupos, y los dos grupos quedan equilibrados (como máximo uno de diferencia).',
      enabled: 'Modo estudio activado',
      seed: 'Semilla',
      seedHint: 'Texto de 4 a 100 caracteres que fija la asignación aleatoria.',
      seedLocked:
        'No se puede cambiar porque ya hay participantes: la asignación dejaría de ser reproducible.',
      seedError: 'La semilla debe tener entre 4 y 100 caracteres.',
      followUpDays: 'Días hasta la valoración final',
      followUpHint: 'Desde la inscripción (90 días ≈ 3 meses).',
      followUpError: 'Entre 7 y 730 días.',
      save: 'Guardar la configuración',
      saved: 'Se ha guardado la configuración del estudio.',
    },
    groups: {
      title: 'Grupos',
      total: 'Total',
    },
    group: {
      INTERVENTION: 'Intervención',
      CONTROL: 'Control',
    },
    enroll: {
      title: 'Inscribir participantes',
      disabled: 'Activa el modo estudio para poder inscribir pacientes.',
      noCandidates: 'Todos los pacientes ya participan.',
      candidates: 'Pacientes que todavía no participan',
      selectAll: 'Seleccionarlos todos',
      selectNone: 'Quitar la selección',
      submit: 'Inscribir y asignar el grupo ({{count}})',
      done: {
        one: 'Se ha inscrito {{count}} paciente: {{intervention}} en el grupo intervención y {{control}} en el grupo control.',
        other:
          'Se han inscrito {{count}} pacientes: {{intervention}} en el grupo intervención y {{control}} en el grupo control.',
      },
    },
    participants: {
      title: 'Participantes',
      empty: 'Todavía no hay ningún participante.',
      patient: 'Paciente',
      group: 'Grupo',
      enrolledAt: 'Inscripción',
      sessions: 'Sesiones hechas',
      activeDays: 'Días activos',
      messages: 'Mensajes',
      initial: 'Valoración inicial',
      final: 'Valoración final',
      finalDueOn: 'Fecha prevista de la final',
      actions: 'Acciones',
      withdraw: 'Retirar',
    },
    state: {
      DONE: 'Hecha',
      PENDING: 'Pendiente',
      NOT_DUE: 'Todavía no toca',
    },
    withdraw: {
      title: 'Retirar a {{name}} del estudio',
      message:
        'Dejará de contar en el estudio; sus datos en Fisiorecuperación no se borran. Si lo vuelves a inscribir, el grupo se asignará de nuevo.',
      confirm: 'Retirar',
      done: '{{name}} ya no participa en el estudio.',
    },
    export: {
      title: 'Exportación seudonimizada',
      contains:
        'Una fila por paciente con un seudónimo estable (P-…), el grupo del estudio, la franja de edad, las zonas tratadas, la adherencia y las sesiones, las valoraciones de las sesiones, la evolución de las valoraciones clínicas (dolor, impacto en la vida diaria, movilidad y fuerza), los cuestionarios y el uso del chat y de las teleconsultas.',
      excludes:
        'No contiene el nombre, el email, la fecha de nacimiento, ningún identificador interno, ningún texto libre (mensajes, comentarios o notas) ni fechas exactas: la edad va por franjas y los días se cuentan desde el día 0 de cada participante. Sin la clave del servidor, el seudónimo no permite saber de quién es cada fila.',
      audit: 'Cada descarga queda registrada en la auditoría.',
      csv: 'Descargar CSV',
      json: 'Descargar JSON',
      preparing: 'Preparando la exportación…',
      done: 'Se ha descargado {{name}}.',
    },
  },
  en: {
    title: 'Study and export',
    intro:
      'Post-design study: it compares the intervention group, which uses Fisiorecuperación, with the control group, and records their usage and the initial and final assessments.',
    loading: 'Loading the study',
    settings: {
      title: 'Settings',
      randomization:
        'Each enrolled patient is randomly assigned to the intervention group or the control group. The assignment is reproducible: the same seed and the same patients always give the same groups, and both groups stay balanced (at most one apart).',
      enabled: 'Study mode enabled',
      seed: 'Seed',
      seedHint: 'Text of 4 to 100 characters that fixes the random assignment.',
      seedLocked:
        'It cannot be changed because there are already participants: the assignment would no longer be reproducible.',
      seedError: 'The seed must have between 4 and 100 characters.',
      followUpDays: 'Days until the final assessment',
      followUpHint: 'From enrolment (90 days ≈ 3 months).',
      followUpError: 'Between 7 and 730 days.',
      save: 'Save settings',
      saved: 'The study settings have been saved.',
    },
    groups: {
      title: 'Groups',
      total: 'Total',
    },
    group: {
      INTERVENTION: 'Intervention',
      CONTROL: 'Control',
    },
    enroll: {
      title: 'Enrol participants',
      disabled: 'Enable study mode to enrol patients.',
      noCandidates: 'All patients are already taking part.',
      candidates: 'Patients not taking part yet',
      selectAll: 'Select all',
      selectNone: 'Clear selection',
      submit: 'Enrol and assign group ({{count}})',
      done: {
        one: '{{count}} patient enrolled: {{intervention}} in the intervention group and {{control}} in the control group.',
        other:
          '{{count}} patients enrolled: {{intervention}} in the intervention group and {{control}} in the control group.',
      },
    },
    participants: {
      title: 'Participants',
      empty: 'There are no participants yet.',
      patient: 'Patient',
      group: 'Group',
      enrolledAt: 'Enrolment',
      sessions: 'Sessions done',
      activeDays: 'Active days',
      messages: 'Messages',
      initial: 'Initial assessment',
      final: 'Final assessment',
      finalDueOn: 'Final assessment due',
      actions: 'Actions',
      withdraw: 'Withdraw',
    },
    state: {
      DONE: 'Done',
      PENDING: 'Pending',
      NOT_DUE: 'Not due yet',
    },
    withdraw: {
      title: 'Withdraw {{name}} from the study',
      message:
        'They will no longer count in the study; their Fisiorecuperación data is not deleted. If you enrol them again, the group will be assigned again.',
      confirm: 'Withdraw',
      done: '{{name}} is no longer taking part in the study.',
    },
    export: {
      title: 'Pseudonymised export',
      contains:
        'One row per patient with a stable pseudonym (P-…), the study group, the age band, the treated areas, adherence and sessions, session ratings, the progress of the clinical assessments (pain, impact on daily life, mobility and strength), questionnaires, and use of the chat and teleconsultations.',
      excludes:
        'It does not contain the name, email, date of birth, any internal identifier, any free text (messages, comments or notes) or exact dates: age is given in bands and days are counted from each participant’s day 0. Without the server key, the pseudonym does not reveal whom each row belongs to.',
      audit: 'Every download is recorded in the audit log.',
      csv: 'Download CSV',
      json: 'Download JSON',
      preparing: 'Preparing the export…',
      done: '{{name}} has been downloaded.',
    },
  },
});
