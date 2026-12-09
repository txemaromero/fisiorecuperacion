/**
 * Traduccions al castellà i a l'anglès del catàleg de demostració (`seed-catalog.ts`, ADR-024). El
 * català és la font. Són traduccions de demostració: quan l'equip clínic validi el català (dosier,
 * ADR-077), cal revisar que diguin el mateix.
 */

export interface Translated<T> {
  es: T;
  en: T;
}

interface ExerciseText {
  title: string;
  description: string;
  precautions: string;
}

interface TreatmentText {
  pathology: string;
  name: string;
  description: string;
}

const STOP_IF_PAIN = {
  es: 'Detente si el dolor aumenta o no desaparece al descansar.',
  en: 'Stop if the pain increases or does not go away when you rest.',
};

export const ZONE_TRANSLATIONS: Record<string, Translated<string>> = {
  cervicals: { es: 'Cervicales', en: 'Neck' },
  espatlla: { es: 'Hombro', en: 'Shoulder' },
  colze: { es: 'Codo', en: 'Elbow' },
  'canell-ma': { es: 'Muñeca / Mano', en: 'Wrist / Hand' },
  lumbar: { es: 'Lumbar / Tronco', en: 'Lower back / Trunk' },
  maluc: { es: 'Cadera', en: 'Hip' },
  genoll: { es: 'Rodilla', en: 'Knee' },
  turmell: { es: 'Tobillo', en: 'Ankle' },
  peu: { es: 'Pie', en: 'Foot' },
};

export const EXERCISE_TRANSLATIONS: Record<string, Translated<ExerciseText>> = {
  'quad-set': {
    es: {
      title: 'Contracción isométrica del cuádriceps',
      description:
        'Tumbado boca arriba con la pierna estirada, presiona la parte de detrás de la rodilla contra la cama y mantén la contracción del músculo del muslo.',
      precautions: `No aguantes la respiración. ${STOP_IF_PAIN.es}`,
    },
    en: {
      title: 'Quadriceps isometric contraction',
      description:
        'Lying on your back with your leg straight, press the back of your knee into the bed and hold the contraction of your thigh muscle.',
      precautions: `Do not hold your breath. ${STOP_IF_PAIN.en}`,
    },
  },
  'heel-slide': {
    es: {
      title: 'Deslizamiento del talón',
      description:
        'Tumbado boca arriba, desliza el talón hacia las nalgas doblando la rodilla tanto como puedas sin forzar y vuelve a estirar la pierna.',
      precautions: 'Movimiento lento y controlado, sin rebotes.',
    },
    en: {
      title: 'Heel slide',
      description:
        'Lying on your back, slide your heel towards your buttocks, bending your knee as far as you can without forcing it, and straighten your leg again.',
      precautions: 'Slow, controlled movement, without bouncing.',
    },
  },
  'straight-leg-raise': {
    es: {
      title: 'Elevación de la pierna estirada',
      description:
        'Tumbado boca arriba con la otra pierna doblada, contrae el muslo y levanta la pierna estirada hasta la altura de la rodilla contraria.',
      precautions:
        'Mantén la zona lumbar apoyada. Si la rodilla se dobla, todavía no toca este ejercicio.',
    },
    en: {
      title: 'Straight leg raise',
      description:
        'Lying on your back with the other leg bent, tighten your thigh and lift the straight leg to the height of the opposite knee.',
      precautions:
        'Keep your lower back on the bed. If your knee bends, you are not ready for this exercise yet.',
    },
  },
  'patellar-mobilization': {
    es: {
      title: 'Movilización de la rótula',
      description:
        'Con la pierna relajada y estirada, mueve suavemente la rótula con los dedos hacia arriba, hacia abajo y hacia los lados.',
      precautions: 'Sin dolor. No lo hagas si hay una herida abierta cerca.',
    },
    en: {
      title: 'Kneecap mobilisation',
      description:
        'With your leg relaxed and straight, gently move your kneecap with your fingers up, down and to the sides.',
      precautions: 'No pain. Do not do it if there is an open wound nearby.',
    },
  },
  'ankle-pumps': {
    es: {
      title: 'Bombeo de tobillo',
      description:
        'Tumbado o sentado, mueve los pies arriba y abajo de forma rítmica, como si pisaras un pedal.',
      precautions: 'Ejercicio suave: se puede hacer varias veces al día.',
    },
    en: {
      title: 'Ankle pumps',
      description:
        'Lying down or sitting, move your feet up and down rhythmically, as if pressing a pedal.',
      precautions: 'Gentle exercise: you can do it several times a day.',
    },
  },
  'knee-extension-seated': {
    es: {
      title: 'Extensión de rodilla sentado',
      description:
        'Sentado en una silla, estira la rodilla hasta dejar la pierna recta, mantén un momento y baja poco a poco.',
      precautions: STOP_IF_PAIN.es,
    },
    en: {
      title: 'Seated knee extension',
      description:
        'Sitting on a chair, straighten your knee until your leg is straight, hold for a moment and lower it slowly.',
      precautions: STOP_IF_PAIN.en,
    },
  },
  'mini-squat': {
    es: {
      title: 'Media sentadilla con apoyo',
      description:
        'De pie, agarrado al respaldo de una silla, dobla ligeramente las rodillas como si fueras a sentarte y vuelve a subir.',
      precautions: 'Las rodillas no deben pasar por delante de las puntas de los pies.',
    },
    en: {
      title: 'Supported mini squat',
      description:
        'Standing and holding the back of a chair, bend your knees slightly as if you were about to sit down, and stand up again.',
      precautions: 'Your knees should not go past your toes.',
    },
  },
  'step-up': {
    es: {
      title: 'Subida al escalón',
      description:
        'Sube a un escalón bajo con la pierna trabajada, estírala del todo arriba y baja de forma controlada.',
      precautions: 'Hazlo al lado de una barandilla o una pared por si pierdes el equilibrio.',
    },
    en: {
      title: 'Step-up',
      description:
        'Step up onto a low step with the leg you are working, straighten it fully at the top and step down in a controlled way.',
      precautions: 'Do it next to a handrail or a wall in case you lose your balance.',
    },
  },
  'hamstring-curl-standing': {
    es: {
      title: 'Flexión de rodilla de pie',
      description:
        'De pie y agarrado a un apoyo, dobla la rodilla llevando el talón hacia las nalgas y baja poco a poco.',
      precautions: 'Mantén las rodillas alineadas y el tronco recto.',
    },
    en: {
      title: 'Standing hamstring curl',
      description:
        'Standing and holding on to a support, bend your knee bringing your heel towards your buttocks, and lower it slowly.',
      precautions: 'Keep your knees aligned and your trunk upright.',
    },
  },
  'wall-squat-isometric': {
    es: {
      title: 'Sentadilla isométrica en la pared',
      description:
        'Apoya la espalda en la pared y baja hasta una flexión de rodilla moderada. Mantén la posición.',
      precautions: 'El dolor durante el ejercicio debe ser leve y debe desaparecer al terminar.',
    },
    en: {
      title: 'Isometric wall squat',
      description:
        'Lean your back against the wall and lower yourself into a moderate knee bend. Hold the position.',
      precautions:
        'Any pain during the exercise should be mild and should go away when you finish.',
    },
  },
  'decline-squat': {
    es: {
      title: 'Sentadilla en plano inclinado',
      description:
        'De pie sobre una superficie inclinada (talones más altos que las puntas), baja lentamente con una pierna y sube con las dos.',
      precautions:
        'Fase de bajada lenta (3 segundos). No lo hagas el día siguiente a un partido o un entrenamiento intenso.',
    },
    en: {
      title: 'Decline squat',
      description:
        'Standing on a sloped surface (heels higher than toes), lower yourself slowly on one leg and come up on both.',
      precautions:
        'Slow lowering phase (3 seconds). Do not do it the day after a match or an intense training session.',
    },
  },
  'hamstring-stretch': {
    es: {
      title: 'Estiramiento de isquiotibiales',
      description:
        'Sentado con una pierna estirada, inclina el tronco hacia delante con la espalda recta hasta notar el estiramiento detrás del muslo.',
      precautions: 'Debe ser un estiramiento agradable, no doloroso. No hagas rebotes.',
    },
    en: {
      title: 'Hamstring stretch',
      description:
        'Sitting with one leg straight, lean your trunk forward with your back straight until you feel a stretch at the back of your thigh.',
      precautions: 'It should be a pleasant stretch, not a painful one. Do not bounce.',
    },
  },
  'calf-stretch': {
    es: {
      title: 'Estiramiento de gemelos en la pared',
      description:
        'Delante de una pared, lleva una pierna hacia atrás con el talón en el suelo y la rodilla estirada, e inclina el cuerpo hacia delante.',
      precautions: 'El talón de atrás no se debe levantar.',
    },
    en: {
      title: 'Wall calf stretch',
      description:
        'Facing a wall, step one leg back with the heel on the floor and the knee straight, and lean your body forward.',
      precautions: 'The back heel should not lift off the floor.',
    },
  },
  'calf-raise': {
    es: {
      title: 'Elevación de talones',
      description: 'De pie y agarrado a un apoyo, ponte de puntillas y baja poco a poco.',
      precautions: 'Empieza con los dos pies antes de hacerlo con uno solo.',
    },
    en: {
      title: 'Heel raise',
      description:
        'Standing and holding on to a support, rise up onto your toes and lower yourself slowly.',
      precautions: 'Start with both feet before doing it on one.',
    },
  },
  'single-leg-balance': {
    es: {
      title: 'Equilibrio sobre una pierna',
      description:
        'Mantén el equilibrio sobre una pierna. Cuando te resulte fácil, pruébalo con los ojos cerrados.',
      precautions: 'Hazlo cerca de una pared o una silla para poder apoyarte.',
    },
    en: {
      title: 'Single-leg balance',
      description: 'Balance on one leg. When it feels easy, try it with your eyes closed.',
      precautions: 'Do it near a wall or a chair so you can hold on.',
    },
  },
  'glute-bridge': {
    es: {
      title: 'Puente de glúteos',
      description:
        'Tumbado boca arriba con las rodillas dobladas, levanta la pelvis hasta alinear hombros, caderas y rodillas.',
      precautions: 'No arquees la zona lumbar; el esfuerzo debe ser de los glúteos.',
    },
    en: {
      title: 'Glute bridge',
      description:
        'Lying on your back with your knees bent, lift your pelvis until your shoulders, hips and knees are in line.',
      precautions: 'Do not arch your lower back; the effort should come from your glutes.',
    },
  },
  clamshell: {
    es: {
      title: 'Apertura en concha',
      description:
        'Tumbado de lado con las rodillas dobladas y los pies juntos, abre la rodilla de arriba sin mover la pelvis.',
      precautions: 'La pelvis debe quedarse quieta: no gires el tronco hacia atrás.',
    },
    en: {
      title: 'Clamshell',
      description:
        'Lying on your side with your knees bent and feet together, open your top knee without moving your pelvis.',
      precautions: 'Keep your pelvis still: do not roll your trunk backwards.',
    },
  },
  'hip-abduction-side': {
    es: {
      title: 'Abducción de cadera tumbado de lado',
      description:
        'Tumbado de lado con la pierna de abajo doblada, levanta la pierna de arriba estirada unos 30 cm y baja poco a poco.',
      precautions: 'La punta del pie mira hacia delante, no hacia arriba.',
    },
    en: {
      title: 'Side-lying hip abduction',
      description:
        'Lying on your side with the bottom leg bent, lift the straight top leg about 30 cm and lower it slowly.',
      precautions: 'Your toes point forward, not up.',
    },
  },
  'hip-flexor-stretch': {
    es: {
      title: 'Estiramiento del psoas',
      description:
        'Con una rodilla en el suelo y el otro pie delante, lleva la pelvis hacia delante hasta notar el estiramiento en la parte delantera de la cadera.',
      precautions: 'Pon un cojín bajo la rodilla del suelo. No arquees la espalda.',
    },
    en: {
      title: 'Hip flexor stretch',
      description:
        'With one knee on the floor and the other foot in front, move your pelvis forward until you feel a stretch at the front of your hip.',
      precautions: 'Put a cushion under the knee on the floor. Do not arch your back.',
    },
  },
  pendulum: {
    es: {
      title: 'Péndulo de Codman',
      description:
        'Inclinado hacia delante y apoyado con el brazo sano, deja colgar el brazo afectado y balancéalo suavemente en círculos pequeños.',
      precautions: 'El movimiento viene del balanceo del cuerpo, no de la fuerza del brazo.',
    },
    en: {
      title: 'Codman pendulum',
      description:
        'Leaning forward and supported on your good arm, let the affected arm hang down and swing it gently in small circles.',
      precautions: 'The movement comes from your body swaying, not from your arm muscles.',
    },
  },
  'wall-slide': {
    es: {
      title: 'Deslizamiento en la pared',
      description:
        'De cara a la pared, desliza las manos hacia arriba tanto como puedas sin dolor y vuelve a bajar.',
      precautions: 'No subas los hombros hacia las orejas.',
    },
    en: {
      title: 'Wall slide',
      description:
        'Facing the wall, slide your hands up as far as you can without pain and bring them back down.',
      precautions: 'Do not shrug your shoulders towards your ears.',
    },
  },
  'external-rotation-band': {
    es: {
      title: 'Rotación externa con banda elástica',
      description:
        'Con el codo pegado al cuerpo y doblado a 90 grados, separa el antebrazo hacia fuera estirando la banda.',
      precautions: 'Empieza con una banda de poca resistencia.',
    },
    en: {
      title: 'External rotation with a resistance band',
      description:
        'With your elbow tucked into your side and bent at 90 degrees, move your forearm outwards, stretching the band.',
      precautions: 'Start with a light resistance band.',
    },
  },
  'scapular-retraction': {
    es: {
      title: 'Retracción escapular',
      description:
        'Sentado o de pie con la espalda recta, junta los omóplatos hacia atrás y hacia abajo, mantén y relaja.',
      precautions: 'No subas los hombros.',
    },
    en: {
      title: 'Shoulder blade squeeze',
      description:
        'Sitting or standing with your back straight, squeeze your shoulder blades back and down, hold and relax.',
      precautions: 'Do not shrug your shoulders.',
    },
  },
  'cross-body-stretch': {
    es: {
      title: 'Estiramiento posterior de hombro',
      description:
        'Lleva el brazo estirado por delante del pecho y ayúdate con la otra mano a acercarlo al cuerpo.',
      precautions: 'Estiramiento suave, sin dolor punzante.',
    },
    en: {
      title: 'Cross-body shoulder stretch',
      description:
        'Bring your straight arm across your chest and use your other hand to pull it towards your body.',
      precautions: 'Gentle stretch, with no sharp pain.',
    },
  },
  'wrist-extensor-eccentric': {
    es: {
      title: 'Excéntrico de los extensores de la muñeca',
      description:
        'Con el antebrazo apoyado y un peso ligero, ayúdate con la otra mano a subir la muñeca y bájala lentamente tú solo.',
      precautions: 'Una molestia leve es aceptable; un dolor intenso, no.',
    },
    en: {
      title: 'Eccentric wrist extension',
      description:
        'With your forearm supported and holding a light weight, use your other hand to lift your wrist, then lower it slowly on your own.',
      precautions: 'Mild discomfort is acceptable; intense pain is not.',
    },
  },
  'wrist-extensor-stretch': {
    es: {
      title: 'Estiramiento de los extensores de la muñeca',
      description:
        'Con el codo estirado y la palma mirando hacia abajo, dobla la muñeca con la ayuda de la otra mano.',
      precautions: 'Sin rebotes.',
    },
    en: {
      title: 'Wrist extensor stretch',
      description:
        'With your elbow straight and your palm facing down, bend your wrist with the help of your other hand.',
      precautions: 'No bouncing.',
    },
  },
  'grip-strength': {
    es: {
      title: 'Prensión con pelota blanda',
      description: 'Aprieta una pelota blanda con toda la mano, mantén unos segundos y relaja.',
      precautions: 'No fuerces si aparece hormigueo en los dedos.',
    },
    en: {
      title: 'Soft ball squeeze',
      description: 'Squeeze a soft ball with your whole hand, hold for a few seconds and relax.',
      precautions: 'Do not force it if your fingers start to tingle.',
    },
  },
  'forearm-rotation': {
    es: {
      title: 'Pronosupinación con peso ligero',
      description:
        'Con el codo a 90 grados y un peso ligero en la mano, gira la palma hacia arriba y hacia abajo poco a poco.',
      precautions: 'Empieza sin peso.',
    },
    en: {
      title: 'Forearm rotation with a light weight',
      description:
        'With your elbow at 90 degrees and a light weight in your hand, slowly turn your palm up and down.',
      precautions: 'Start without a weight.',
    },
  },
  'tendon-glides': {
    es: {
      title: 'Deslizamientos tendinosos de los dedos',
      description:
        'Pasa por las posiciones de mano abierta, gancho, puño y puño recto, de forma lenta.',
      precautions: 'Sin forzar las articulaciones.',
    },
    en: {
      title: 'Tendon gliding exercises',
      description:
        'Move slowly through the open hand, hook, full fist and straight fist positions.',
      precautions: 'Without forcing the joints.',
    },
  },
  'wrist-flexion-extension': {
    es: {
      title: 'Flexoextensión activa de la muñeca',
      description:
        'Con el antebrazo apoyado en la mesa y la mano fuera, mueve la muñeca arriba y abajo tanto como puedas sin dolor.',
      precautions: 'Movimiento lento.',
    },
    en: {
      title: 'Active wrist flexion and extension',
      description:
        'With your forearm resting on the table and your hand over the edge, move your wrist up and down as far as you can without pain.',
      precautions: 'Slow movement.',
    },
  },
  'chin-tuck': {
    es: {
      title: 'Retracción cervical',
      description:
        'Sentado con la espalda recta, lleva la cabeza hacia atrás como si hicieras «papada», sin mirar hacia abajo.',
      precautions: 'Si aparece hormigueo en los brazos, detente y consulta.',
    },
    en: {
      title: 'Chin tuck',
      description:
        'Sitting with your back straight, draw your head straight back as if making a double chin, without looking down.',
      precautions: 'If your arms start to tingle, stop and seek advice.',
    },
  },
  'neck-rotation': {
    es: {
      title: 'Rotación cervical activa',
      description:
        'Gira la cabeza poco a poco hacia un lado y después hacia el otro, hasta donde puedas sin dolor.',
      precautions: 'Nunca de forma brusca.',
    },
    en: {
      title: 'Active neck rotation',
      description:
        'Slowly turn your head to one side and then to the other, as far as you can without pain.',
      precautions: 'Never jerk your head.',
    },
  },
  'upper-trap-stretch': {
    es: {
      title: 'Estiramiento del trapecio superior',
      description:
        'Inclina la cabeza hacia un lado y ayúdate suavemente con la mano del mismo lado.',
      precautions: 'Estiramiento suave. Mantén el hombro contrario hacia abajo.',
    },
    en: {
      title: 'Upper trapezius stretch',
      description: 'Tilt your head to one side and help it gently with the hand on the same side.',
      precautions: 'Gentle stretch. Keep the opposite shoulder down.',
    },
  },
  'pelvic-tilt': {
    es: {
      title: 'Basculación pélvica',
      description:
        'Tumbado boca arriba con las rodillas dobladas, aplana la zona lumbar contra el suelo y relaja.',
      precautions: 'Respira con normalidad.',
    },
    en: {
      title: 'Pelvic tilt',
      description:
        'Lying on your back with your knees bent, flatten your lower back against the floor and relax.',
      precautions: 'Breathe normally.',
    },
  },
  'cat-camel': {
    es: {
      title: 'Gato y camello',
      description:
        'A cuatro patas, redondea la espalda hacia arriba y después déjala bajar suavemente.',
      precautions: 'Movimiento lento, dentro del rango sin dolor.',
    },
    en: {
      title: 'Cat–camel',
      description: 'On all fours, round your back up and then let it sink down gently.',
      precautions: 'Slow movement, within the pain-free range.',
    },
  },
  'knee-to-chest': {
    es: {
      title: 'Rodillas al pecho',
      description:
        'Tumbado boca arriba, lleva las rodillas hacia el pecho con la ayuda de las manos y mantén.',
      precautions: 'Si el dolor se irradia a la pierna, detente.',
    },
    en: {
      title: 'Knees to chest',
      description:
        'Lying on your back, bring your knees towards your chest with the help of your hands and hold.',
      precautions: 'If the pain spreads down your leg, stop.',
    },
  },
  'bird-dog': {
    es: {
      title: 'Cuadrupedia alterna',
      description:
        'A cuatro patas, estira a la vez un brazo y la pierna contraria manteniendo la espalda quieta.',
      precautions: 'La espalda no se debe girar ni arquear.',
    },
    en: {
      title: 'Bird dog',
      description:
        'On all fours, stretch out one arm and the opposite leg at the same time, keeping your back still.',
      precautions: 'Your back should not twist or arch.',
    },
  },
  'ankle-alphabet': {
    es: {
      title: 'Alfabeto con el tobillo',
      description:
        'Sentado con la pierna en el aire, «escribe» las letras del alfabeto con la punta del pie.',
      precautions: 'Mueve solo el tobillo, no toda la pierna.',
    },
    en: {
      title: 'Ankle alphabet',
      description:
        'Sitting with your leg raised, “write” the letters of the alphabet with your toes.',
      precautions: 'Move only your ankle, not your whole leg.',
    },
  },
  'band-eversion': {
    es: {
      title: 'Eversión con banda elástica',
      description:
        'Sentado, con una banda alrededor del pie, gira la planta del pie hacia fuera contra la resistencia.',
      precautions: 'Empieza con una banda suave.',
    },
    en: {
      title: 'Ankle eversion with a resistance band',
      description:
        'Sitting with a band around your foot, turn the sole of your foot outwards against the resistance.',
      precautions: 'Start with a light band.',
    },
  },
  'towel-curl': {
    es: {
      title: 'Arrugar la toalla con los dedos',
      description: 'Sentado con el pie sobre una toalla, arrúgala hacia ti usando solo los dedos.',
      precautions: 'Sin calambres: si aparecen, descansa.',
    },
    en: {
      title: 'Towel scrunch',
      description:
        'Sitting with your foot on a towel, scrunch it towards you using only your toes.',
      precautions: 'No cramps: if they appear, rest.',
    },
  },
  'plantar-fascia-stretch': {
    es: {
      title: 'Estiramiento de la fascia plantar',
      description:
        'Sentado, coge los dedos del pie y estíralos hacia ti hasta notar el estiramiento en la planta.',
      precautions: 'Muy útil por la mañana, antes de los primeros pasos.',
    },
    en: {
      title: 'Plantar fascia stretch',
      description:
        'Sitting, hold your toes and pull them towards you until you feel a stretch in the sole of your foot.',
      precautions: 'Very useful in the morning, before your first steps.',
    },
  },
  'foot-roll': {
    es: {
      title: 'Masaje plantar con pelota',
      description:
        'Sentado, haz rodar una pelota bajo la planta del pie desde el talón hasta los dedos.',
      precautions: 'Presión moderada.',
    },
    en: {
      title: 'Foot massage with a ball',
      description: 'Sitting, roll a ball under the sole of your foot from your heel to your toes.',
      precautions: 'Moderate pressure.',
    },
  },
};

export const TREATMENT_TRANSLATIONS: Record<string, Translated<TreatmentText>> = {
  'knee-replacement-1': {
    es: {
      pathology: 'Prótesis de rodilla',
      name: 'Ejercicio terapéutico prótesis de rodilla (Fase 1)',
      description:
        'Primeras semanas después de la intervención: recuperar la movilidad y activar el cuádriceps.',
    },
    en: {
      pathology: 'Knee replacement',
      name: 'Therapeutic exercise after knee replacement (Phase 1)',
      description: 'First weeks after surgery: regain movement and activate the quadriceps.',
    },
  },
  'knee-replacement-2': {
    es: {
      pathology: 'Prótesis de rodilla',
      name: 'Ejercicio terapéutico prótesis de rodilla (Fase 2)',
      description:
        'Ganar fuerza y volver a las actividades del día a día (escaleras, levantarse de la silla).',
    },
    en: {
      pathology: 'Knee replacement',
      name: 'Therapeutic exercise after knee replacement (Phase 2)',
      description:
        'Build strength and return to everyday activities (stairs, getting up from a chair).',
    },
  },
  'knee-osteoarthritis': {
    es: {
      pathology: 'Artrosis de rodilla',
      name: 'Ejercicio terapéutico artrosis de rodilla',
      description: 'Fuerza y movilidad para reducir el dolor y mantener la función.',
    },
    en: {
      pathology: 'Knee osteoarthritis',
      name: 'Therapeutic exercise for knee osteoarthritis',
      description: 'Strength and mobility to reduce pain and maintain function.',
    },
  },
  'baker-cyst': {
    es: {
      pathology: 'Quiste de Baker',
      name: 'Quiste de Baker',
      description:
        'Movilidad y estiramientos para aliviar la tensión de la parte posterior de la rodilla.',
    },
    en: {
      pathology: 'Baker’s cyst',
      name: 'Baker’s cyst',
      description: 'Mobility and stretches to relieve tension at the back of the knee.',
    },
  },
  'patellar-tendinopathy': {
    es: {
      pathology: 'Tendinopatía rotuliana',
      name: 'Tendinopatía del tendón rotuliano',
      description:
        'Carga progresiva del tendón: isométricos, excéntricos y ejercicios funcionales.',
    },
    en: {
      pathology: 'Patellar tendinopathy',
      name: 'Patellar tendinopathy',
      description: 'Progressive tendon loading: isometric, eccentric and functional exercises.',
    },
  },
  'hip-osteoarthritis': {
    es: {
      pathology: 'Artrosis de cadera',
      name: 'Ejercicio terapéutico artrosis de cadera',
      description: 'Fortalecer la musculatura de la cadera y mantener su movilidad.',
    },
    en: {
      pathology: 'Hip osteoarthritis',
      name: 'Therapeutic exercise for hip osteoarthritis',
      description: 'Strengthen the hip muscles and maintain hip mobility.',
    },
  },
  'hip-replacement-1': {
    es: {
      pathology: 'Prótesis de cadera',
      name: 'Ejercicio terapéutico prótesis de cadera (Fase 1)',
      description:
        'Ejercicios suaves de los primeros días, siempre dentro de las restricciones que te hayan indicado.',
    },
    en: {
      pathology: 'Hip replacement',
      name: 'Therapeutic exercise after hip replacement (Phase 1)',
      description:
        'Gentle exercises for the first days, always within the restrictions you have been given.',
    },
  },
  'rotator-cuff': {
    es: {
      pathology: 'Tendinopatía del manguito de los rotadores',
      name: 'Tendinopatía del manguito de los rotadores',
      description: 'Movilidad sin dolor y fortalecimiento progresivo de la musculatura del hombro.',
    },
    en: {
      pathology: 'Rotator cuff tendinopathy',
      name: 'Rotator cuff tendinopathy',
      description: 'Pain-free mobility and progressive strengthening of the shoulder muscles.',
    },
  },
  'frozen-shoulder': {
    es: {
      pathology: 'Capsulitis adhesiva',
      name: 'Hombro rígido (capsulitis adhesiva)',
      description: 'Recuperar el rango de movimiento poco a poco.',
    },
    en: {
      pathology: 'Adhesive capsulitis',
      name: 'Frozen shoulder (adhesive capsulitis)',
      description: 'Gradually regain range of movement.',
    },
  },
  'tennis-elbow': {
    es: {
      pathology: 'Epicondilitis',
      name: 'Epicondilitis (codo de tenista)',
      description: 'Carga progresiva de los extensores de la muñeca y estiramientos.',
    },
    en: {
      pathology: 'Lateral epicondylitis',
      name: 'Tennis elbow (lateral epicondylitis)',
      description: 'Progressive loading of the wrist extensors and stretches.',
    },
  },
  'wrist-fracture': {
    es: {
      pathology: 'Fractura de muñeca',
      name: 'Rehabilitación después de una fractura de muñeca',
      description: 'Recuperar la movilidad de la muñeca y de los dedos y la fuerza de prensión.',
    },
    en: {
      pathology: 'Wrist fracture',
      name: 'Rehabilitation after a wrist fracture',
      description: 'Regain wrist and finger mobility and grip strength.',
    },
  },
  'neck-pain': {
    es: {
      pathology: 'Cervicalgia',
      name: 'Cervicalgia mecánica',
      description: 'Control postural, movilidad y estiramientos suaves del cuello.',
    },
    en: {
      pathology: 'Neck pain',
      name: 'Mechanical neck pain',
      description: 'Postural control, mobility and gentle neck stretches.',
    },
  },
  'low-back-pain': {
    es: {
      pathology: 'Lumbalgia',
      name: 'Lumbalgia inespecífica',
      description: 'Movimiento, control motor y fuerza del tronco.',
    },
    en: {
      pathology: 'Low back pain',
      name: 'Non-specific low back pain',
      description: 'Movement, motor control and trunk strength.',
    },
  },
  'ankle-sprain-1': {
    es: {
      pathology: 'Esguince de tobillo',
      name: 'Esguince de tobillo (Fase 1)',
      description: 'Fase inicial: movilidad y reducción de la inflamación.',
    },
    en: {
      pathology: 'Ankle sprain',
      name: 'Ankle sprain (Phase 1)',
      description: 'Initial phase: mobility and reducing swelling.',
    },
  },
  'ankle-sprain-2': {
    es: {
      pathology: 'Esguince de tobillo',
      name: 'Esguince de tobillo (Fase 2)',
      description: 'Fuerza y equilibrio para prevenir recaídas.',
    },
    en: {
      pathology: 'Ankle sprain',
      name: 'Ankle sprain (Phase 2)',
      description: 'Strength and balance to stop it happening again.',
    },
  },
  'plantar-fasciitis': {
    es: {
      pathology: 'Fascitis plantar',
      name: 'Fascitis plantar',
      description: 'Estiramientos y fortalecimiento del pie y de la pierna.',
    },
    en: {
      pathology: 'Plantar fasciitis',
      name: 'Plantar fasciitis',
      description: 'Stretches and strengthening for the foot and leg.',
    },
  },
  'acl-draft': {
    es: {
      pathology: 'Ligamento cruzado anterior',
      name: 'Ligamento cruzado anterior (borrador)',
      description: 'Borrador en preparación.',
    },
    en: {
      pathology: 'Anterior cruciate ligament',
      name: 'Anterior cruciate ligament (draft)',
      description: 'Draft in preparation.',
    },
  },
  'trochanteric-bursitis-review': {
    es: {
      pathology: 'Bursitis trocantérea',
      name: 'Bursitis trocantérea (en revisión)',
      description: 'Pendiente de la revisión de un fisioterapeuta.',
    },
    en: {
      pathology: 'Trochanteric bursitis',
      name: 'Trochanteric bursitis (in review)',
      description: 'Pending review by a physiotherapist.',
    },
  },
};
