# Dosier de validación clínica del contenido de demostración

> Se genera a partir del seed con `pnpm --filter @e-rehab/api clinical-dossier`: no lo edites a mano. La CI comprueba que esté al día.

**Para quién**: el equipo de fisioterapia que tiene que validar el contenido antes de usar Fisiorecuperación con pacientes.

Todo lo que hay aquí lo escribió el equipo de desarrollo como **contenido de demostración**, sin fuentes bibliográficas. En la app va marcado como _Contingut de demostració — pendent de validació professional_. No se puede usar con pacientes hasta que un fisioterapeuta lo valide.

## Cómo revisarlo

- Cada elemento tiene tres casillas: **Aprobado**, **Aprobado con cambios** (anota debajo la corrección) y **Retirar** (no debe aparecer en la app).
- **En cada ejercicio**:
  - que la descripción se entienda sin ayuda y sea segura;
  - que las precauciones sean suficientes;
  - que la carga por defecto sea razonable (el fisioterapeuta la puede ajustar para cada paciente en su plan).
- **En cada tratamiento**: la patología, la descripción, qué ejercicios incluye y en qué orden, y si las fases tienen sentido.
- **Idioma**: los textos están en catalán, que es la versión de referencia. El catálogo y el cuestionario también están en castellano y en inglés (traducciones de demostración): cuando se valide el catalán, hay que revisar que las traducciones digan lo mismo.
- **Vídeos**: todos los ejercicios usan el mismo vídeo genérico. Hay que grabar uno para cada ejercicio aprobado, en MP4 (H.264), y, si tiene voz, hacer sus subtítulos WebVTT en catalán, castellano e inglés.
- **Cargas**: «mantener» es lo que dura cada repetición y «días por semana», cuántos días se hace.

### Qué pasa después

1. Las correcciones se pasan al backoffice (Catàleg). Una persona edita el contenido y otro fisioterapeuta, distinto del autor, lo valida antes de publicarlo. Así funciona el flujo editorial de la app.
2. Al validarlo, se quita la marca de demostración y se añaden las fuentes.
3. En producción no se carga el seed de demostración: el contenido validado se exporta del entorno donde se ha corregido y se importa con la CLI de la API (`content:import`, ver docs/DEPLOY.md). Se publica con el fisioterapeuta que firma este dosier como validador.

## Resumen

| Contenido                        | Cantidad |
| -------------------------------- | -------- |
| Zonas del cuerpo                 | 9        |
| Tratamientos publicados          | 16       |
| Tratamientos sin publicar        | 2        |
| Ejercicios                       | 42       |
| Preguntas del cuestionario final | 7        |
| Respuestas rápidas del chat      | 4        |

## 1. Reglas del seguimiento

Son las reglas que deciden cuándo se avisa al fisioterapeuta y qué mensajes de seguridad ve el paciente.

| Regla                                 | Valor actual                                                                                                                                                                                          | Revisión       |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Valoración de cada sesión             | De 1 («Molt malament») a 10 («Molt bé»)                                                                                                                                                               | ☐ Sí ☐ Cambiar |
| Alerta «valoración baja»              | Valoración de 4 o menos                                                                                                                                                                               | ☐ Sí ☐ Cambiar |
| Alerta «duda»                         | El paciente responde que sí a «Tens algun dubte o problema amb l'última sessió?» y la valoración es mayor que 4                                                                                       | ☐ Sí ☐ Cambiar |
| Alerta «sesiones perdidas»            | 3 sesiones perdidas seguidas                                                                                                                                                                          | ☐ Sí ☐ Cambiar |
| Horario de atención del chat          | «de dilluns a divendres, de 8:00 a 20:00»; se puede cambiar en el backoffice                                                                                                                          | ☐ Sí ☐ Cambiar |
| Tiempo máximo de respuesta del chat   | 48 horas (en la app, «2 dies»). En la bandeja, verde hasta 24 h, ámbar hasta 48 h y rojo después                                                                                                      | ☐ Sí ☐ Cambiar |
| Respuesta automática fuera de horario | «Gràcies pel missatge. Ara som fora de l'horari d'atenció (de dilluns a divendres, de 8:00 a 20:00). Et respondrem tan aviat com puguem i, com a màxim, en 2 dies. Si és una urgència, truca al 112.» | ☐ Sí ☐ Cambiar |
| Aviso de urgencias en el chat         | «El xat no és un servei d'urgències. Si és una urgència, truca al 112.»                                                                                                                               | ☐ Sí ☐ Cambiar |
| Aviso médico de la app                | «El contingut d'aquesta APP no substitueix l'atenció personalitzada dels professionals de la salut.»                                                                                                  | ☐ Sí ☐ Cambiar |

**Correcciones:**

## 2. Valoración después de cada sesión

Lo que ve el paciente al acabar una sesión. Puede adjuntar fotos o vídeos, y «Observacions» abre el chat con su fisioterapeuta.

| Texto                                   | En la app                                                                               | Revisión       |
| --------------------------------------- | --------------------------------------------------------------------------------------- | -------------- |
| Título                                  | «Explica'ns com ha anat»                                                                | ☐ Sí ☐ Cambiar |
| Pregunta de la valoración               | «Com valores la sessió?»                                                                | ☐ Sí ☐ Cambiar |
| Pregunta de las dudas                   | «Tens algun dubte o problema amb l'última sessió?»                                      | ☐ Sí ☐ Cambiar |
| Comentario si hay dudas                 | «Explica’ns el dubte o el problema»                                                     | ☐ Sí ☐ Cambiar |
| Comentario opcional                     | «Vols afegir-hi alguna cosa? (opcional)»                                                | ☐ Sí ☐ Cambiar |
| Respuesta si se avisa al fisioterapeuta | «Gràcies per explicar-nos-ho. El teu fisioterapeuta ho revisarà i et dirà alguna cosa.» | ☐ Sí ☐ Cambiar |
| Respuesta con una valoración alta       | «Molt bé! Una sessió més cap a la recuperació.»                                         | ☐ Sí ☐ Cambiar |
| Respuesta en los demás casos            | «Gràcies! Cada sessió compta.»                                                          | ☐ Sí ☐ Cambiar |

**Correcciones:**

## 3. Zonas del cuerpo

Son las zonas del mapa corporal desde donde el paciente busca ejercicios.

| Zona           | Se ve en el mapa | Grupo                   | Revisión       |
| -------------- | ---------------- | ----------------------- | -------------- |
| Cervicals      | detrás           | Cervical y craneal      | ☐ Sí ☐ Cambiar |
| Espatlla       | delante y detrás | Extremidades superiores | ☐ Sí ☐ Cambiar |
| Colze          | delante y detrás | Extremidades superiores | ☐ Sí ☐ Cambiar |
| Canell / Mà    | delante          | Extremidades superiores | ☐ Sí ☐ Cambiar |
| Lumbar / Tronc | detrás           | Tronco                  | ☐ Sí ☐ Cambiar |
| Maluc          | delante          | Extremidades inferiores | ☐ Sí ☐ Cambiar |
| Genoll         | delante          | Extremidades inferiores | ☐ Sí ☐ Cambiar |
| Turmell        | delante y detrás | Extremidades inferiores | ☐ Sí ☐ Cambiar |
| Peu            | delante          | Extremidades inferiores | ☐ Sí ☐ Cambiar |

**Correcciones:**

## 4. Tratamientos

Los tratamientos publicados son los que el paciente ve en la app y los que el fisioterapeuta usa como fases de un plan.

### Cervicals

#### T12 · Cervicàlgia mecànica

- **Patología**: Cervicàlgia
- **Zona**: Cervicals
- **Descripción**: Control postural, mobilitat i estiraments suaus del coll.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E31 Retracció cervical — 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana
  2. E32 Rotació cervical activa — 2 series de 10 repeticiones · 7 días por semana
  3. E33 Estirament del trapezi superior — 3 series de 30 s · descanso de 15 s · 7 días por semana
  4. E23 Retracció escapular — 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

### Espatlla

#### T08 · Tendinopatia del manegot dels rotadors

- **Patología**: Tendinopatia del manegot dels rotadors
- **Zona**: Espatlla
- **Descripción**: Mobilitat sense dolor i enfortiment progressiu de la musculatura de l'espatlla.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E20 Pèndol de Codman — 2 series de 1 min · 7 días por semana
  2. E23 Retracció escapular — 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana
  3. E22 Rotació externa amb banda elàstica — 3 series de 12 repeticiones · descanso de 45 s · 4 días por semana
  4. E21 Lliscament a la paret — 2 series de 10 repeticiones · descanso de 30 s · 7 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### T09 · Espatlla rígida (capsulitis adhesiva)

- **Patología**: Capsulitis adhesiva
- **Zona**: Espatlla
- **Descripción**: Recuperar el rang de moviment a poc a poc.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E20 Pèndol de Codman — 2 series de 1 min · 7 días por semana
  2. E21 Lliscament a la paret — 2 series de 10 repeticiones · descanso de 30 s · 7 días por semana
  3. E24 Estirament posterior d'espatlla — 3 series de 30 s · descanso de 15 s · 7 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

### Colze

#### T10 · Epicondilitis (colze de tennista)

- **Patología**: Epicondilitis
- **Zona**: Colze
- **Descripción**: Càrrega progressiva dels extensors del canell i estiraments.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E25 Excèntric d'extensors del canell — 3 series de 15 repeticiones · descanso de 1 min · 5 días por semana
  2. E26 Estirament d'extensors del canell — 3 series de 30 s · descanso de 15 s · 7 días por semana
  3. E27 Prensió amb pilota tova — 3 series de 10 repeticiones · mantener 3 s · descanso de 30 s · 5 días por semana
  4. E28 Pronosupinació amb pes lleuger — 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

### Canell / Mà

#### T11 · Rehabilitació després de fractura de canell

- **Patología**: Fractura de canell
- **Zona**: Canell / Mà
- **Descripción**: Recuperar la mobilitat del canell i dels dits i la força de prensió.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E30 Flexoextensió activa del canell — 2 series de 15 repeticiones · descanso de 30 s · 7 días por semana
  2. E29 Lliscaments tendinosos dels dits — 2 series de 10 repeticiones · 7 días por semana
  3. E27 Prensió amb pilota tova — 3 series de 10 repeticiones · mantener 3 s · descanso de 30 s · 5 días por semana
  4. E28 Pronosupinació amb pes lleuger — 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

### Lumbar / Tronc

#### T13 · Lumbàlgia inespecífica

- **Patología**: Lumbàlgia
- **Zona**: Lumbar / Tronc
- **Descripción**: Moviment, control motor i força del tronc.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E34 Basculació pèlvica — 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana
  2. E35 Gat i camell — 2 series de 10 repeticiones · 7 días por semana
  3. E36 Genolls al pit — 3 series de 30 s · descanso de 15 s · 7 días por semana
  4. E37 Quadrupèdia alterna — 3 series de 8 repeticiones · mantener 3 s · descanso de 45 s · 5 días por semana
  5. E16 Pont de glutis — 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

### Maluc

#### T06 · Exercici terapèutic artrosi de maluc

- **Patología**: Artrosi de maluc
- **Zona**: Maluc
- **Descripción**: Enfortir la musculatura del maluc i mantenir-ne la mobilitat.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E16 Pont de glutis — 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana
  2. E17 Obertura en petxina — 3 series de 15 repeticiones · descanso de 45 s · 5 días por semana
  3. E18 Abducció de maluc estirat de costat — 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana
  4. E19 Estirament del psoes — 3 series de 30 s · descanso de 15 s · 7 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### T07 · Exercici terapèutic pròtesi de maluc (Fase 1)

- **Patología**: Pròtesi de maluc
- **Zona**: Maluc · **Fase**: 1
- **Descripción**: Exercicis suaus dels primers dies, sempre dins les restriccions que t'hagin indicat.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E05 Bombeig de turmell — 3 series de 20 repeticiones · 7 días por semana
  2. E01 Contracció isomètrica del quàdriceps — 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana
  3. E02 Lliscament del taló — 2 series de 15 repeticiones · descanso de 30 s · 7 días por semana
  4. E16 Pont de glutis — 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

### Genoll

#### T01 · Exercici terapèutic pròtesi de genoll (Fase 1)

- **Patología**: Pròtesi de genoll
- **Zona**: Genoll · **Fase**: 1
- **Descripción**: Primeres setmanes després de la intervenció: recuperar la mobilitat i activar el quàdriceps.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E01 Contracció isomètrica del quàdriceps — 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana
  2. E02 Lliscament del taló — 2 series de 15 repeticiones · descanso de 30 s · 7 días por semana
  3. E03 Elevació de la cama estirada — 3 series de 10 repeticiones · descanso de 45 s · 5 días por semana
  4. E04 Mobilització de la ròtula — 2 series de 10 repeticiones · 7 días por semana
  5. E05 Bombeig de turmell — 3 series de 20 repeticiones · 7 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### T02 · Exercici terapèutic pròtesi de genoll (Fase 2)

- **Patología**: Pròtesi de genoll
- **Zona**: Genoll · **Fase**: 2
- **Descripción**: Guanyar força i tornar a les activitats del dia a dia (escales, aixecar-se de la cadira).
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E06 Extensió de genoll asseguda — 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana
  2. E07 Mig esquat amb suport — 3 series de 10 repeticiones · descanso de 1 min · 4 días por semana
  3. E08 Pujada a l'esglaó — 3 series de 10 repeticiones · descanso de 1 min · 4 días por semana
  4. E09 Flexió de genoll de peu — 3 series de 12 repeticiones · descanso de 45 s · 4 días por semana
  5. E14 Elevació de talons — 3 series de 15 repeticiones · descanso de 45 s · 5 días por semana
  6. E15 Equilibri monopodal — 3 series de 30 s · descanso de 30 s · 7 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### T03 · Exercici terapèutic artrosi de genoll

- **Patología**: Artrosi de genoll
- **Zona**: Genoll
- **Descripción**: Força i mobilitat per reduir el dolor i mantenir la funció.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E01 Contracció isomètrica del quàdriceps — 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana
  2. E03 Elevació de la cama estirada — 3 series de 10 repeticiones · descanso de 45 s · 5 días por semana
  3. E07 Mig esquat amb suport — 3 series de 10 repeticiones · descanso de 1 min · 4 días por semana
  4. E16 Pont de glutis — 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana
  5. E12 Estirament d'isquiotibials — 3 series de 30 s · descanso de 15 s · 7 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### T04 · Quist de Baker

- **Patología**: Quist de Baker
- **Zona**: Genoll
- **Descripción**: Mobilitat i estiraments per alleujar la tensió de la part posterior del genoll.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E02 Lliscament del taló — 2 series de 15 repeticiones · descanso de 30 s · 7 días por semana
  2. E12 Estirament d'isquiotibials — 3 series de 30 s · descanso de 15 s · 7 días por semana
  3. E13 Estirament de bessons a la paret — 3 series de 30 s · descanso de 15 s · 7 días por semana
  4. E06 Extensió de genoll asseguda — 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### T05 · Tendinopatia del tendó rotulià

- **Patología**: Tendinopatia rotuliana
- **Zona**: Genoll
- **Descripción**: Càrrega progressiva del tendó: isomètrics, excèntrics i exercicis funcionals.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E10 Esquat isomètric a la paret — 5 series de 45 s · descanso de 1 min · 5 días por semana
  2. E11 Esquat en pla inclinat — 3 series de 15 repeticiones · descanso de 90 s · 3 días por semana
  3. E08 Pujada a l'esglaó — 3 series de 10 repeticiones · descanso de 1 min · 4 días por semana
  4. E12 Estirament d'isquiotibials — 3 series de 30 s · descanso de 15 s · 7 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

### Turmell

#### T14 · Esquinç de turmell (Fase 1)

- **Patología**: Esquinç de turmell
- **Zona**: Turmell · **Fase**: 1
- **Descripción**: Fase inicial: mobilitat i reducció de la inflamació.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E05 Bombeig de turmell — 3 series de 20 repeticiones · 7 días por semana
  2. E38 Alfabet amb el turmell — 2 series · 7 días por semana
  3. E13 Estirament de bessons a la paret — 3 series de 30 s · descanso de 15 s · 7 días por semana
  4. E40 Arrugar la tovallola amb els dits — 3 series de 10 repeticiones · descanso de 30 s · 5 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### T15 · Esquinç de turmell (Fase 2)

- **Patología**: Esquinç de turmell
- **Zona**: Turmell · **Fase**: 2
- **Descripción**: Força i equilibri per prevenir recaigudes.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E15 Equilibri monopodal — 3 series de 30 s · descanso de 30 s · 7 días por semana
  2. E14 Elevació de talons — 3 series de 15 repeticiones · descanso de 45 s · 5 días por semana
  3. E39 Eversió amb banda elàstica — 3 series de 12 repeticiones · descanso de 45 s · 4 días por semana
  4. E08 Pujada a l'esglaó — 3 series de 10 repeticiones · descanso de 1 min · 4 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

### Peu

#### T16 · Fasciïtis plantar

- **Patología**: Fasciïtis plantar
- **Zona**: Peu
- **Descripción**: Estiraments i enfortiment del peu i de la cama.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E41 Estirament de la fàscia plantar — 3 series de 30 s · descanso de 15 s · 7 días por semana
  2. E42 Massatge plantar amb pilota — 1 serie de 2 min · 7 días por semana
  3. E13 Estirament de bessons a la paret — 3 series de 30 s · descanso de 15 s · 7 días por semana
  4. E40 Arrugar la tovallola amb els dits — 3 series de 10 repeticiones · descanso de 30 s · 5 días por semana
  5. E14 Elevació de talons — 3 series de 15 repeticiones · descanso de 45 s · 5 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

### Sin publicar

No aparecen en la app. Hay que decidir si se completan o se eliminan.

#### T17 · Lligament encreuat anterior (esborrany)

- **Patología**: Lligament encreuat anterior
- **Zona**: Genoll
- **Estado**: borrador
- **Descripción**: Esborrany en preparació.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E01 Contracció isomètrica del quàdriceps — 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### T18 · Bursitis trocantèria (en revisió)

- **Patología**: Bursitis trocantèria
- **Zona**: Maluc
- **Estado**: en revisión
- **Descripción**: Pendent de la revisió d'un fisioterapeuta.
- **Fuentes**: ninguna (hay que añadirlas al validarlo)
- **Ejercicios, en este orden**:
  1. E17 Obertura en petxina — 3 series de 15 repeticiones · descanso de 45 s · 5 días por semana
  2. E16 Pont de glutis — 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

## 5. Ejercicios

Cada ejercicio tiene una carga por defecto. El fisioterapeuta la puede cambiar para cada paciente al crear el plan.

#### E01 · Contracció isomètrica del quàdriceps

- **Descripción**: Estirat d'esquena amb la cama estirada, prem la part de darrere del genoll contra el llit i mantén la contracció del múscul de la cuixa.
- **Precauciones**: No aguantis la respiració. Atura't si el dolor augmenta o no desapareix en descansar.
- **Carga por defecto**: 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana
- **Etiquetas**: quàdriceps, isomètric
- **Se usa en**: T01 Exercici terapèutic pròtesi de genoll (Fase 1); T03 Exercici terapèutic artrosi de genoll; T07 Exercici terapèutic pròtesi de maluc (Fase 1); T17 Lligament encreuat anterior (esborrany) — sin publicar
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E02 · Lliscament del taló

- **Descripción**: Estirat d'esquena, fes lliscar el taló cap a les natges doblegant el genoll tant com puguis sense forçar i torna a estirar la cama.
- **Precauciones**: Moviment lent i controlat, sense rebots.
- **Carga por defecto**: 2 series de 15 repeticiones · descanso de 30 s · 7 días por semana
- **Etiquetas**: mobilitat, flexió de genoll
- **Se usa en**: T01 Exercici terapèutic pròtesi de genoll (Fase 1); T04 Quist de Baker; T07 Exercici terapèutic pròtesi de maluc (Fase 1)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E03 · Elevació de la cama estirada

- **Descripción**: Estirat d'esquena amb l'altra cama doblegada, contrau la cuixa i aixeca la cama estirada fins a l'altura del genoll contrari.
- **Precauciones**: Mantén la zona lumbar recolzada. Si el genoll es doblega, encara no toca aquest exercici.
- **Carga por defecto**: 3 series de 10 repeticiones · descanso de 45 s · 5 días por semana
- **Etiquetas**: quàdriceps, força
- **Se usa en**: T01 Exercici terapèutic pròtesi de genoll (Fase 1); T03 Exercici terapèutic artrosi de genoll
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E04 · Mobilització de la ròtula

- **Descripción**: Amb la cama relaxada i estirada, mou suaument la ròtula amb els dits amunt, avall i cap als costats.
- **Precauciones**: Sense dolor. No ho facis si hi ha una ferida oberta a prop.
- **Carga por defecto**: 2 series de 10 repeticiones · 7 días por semana
- **Etiquetas**: ròtula, mobilitat
- **Se usa en**: T01 Exercici terapèutic pròtesi de genoll (Fase 1)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E05 · Bombeig de turmell

- **Descripción**: Estirat o assegut, mou els peus amunt i avall de manera rítmica, com si premessis un pedal.
- **Precauciones**: Exercici suau: es pot fer diverses vegades al dia.
- **Carga por defecto**: 3 series de 20 repeticiones · 7 días por semana
- **Etiquetas**: circulació, mobilitat
- **Se usa en**: T01 Exercici terapèutic pròtesi de genoll (Fase 1); T07 Exercici terapèutic pròtesi de maluc (Fase 1); T14 Esquinç de turmell (Fase 1)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E06 · Extensió de genoll asseguda

- **Descripción**: Assegut en una cadira, estira el genoll fins a deixar la cama recta, mantén un moment i baixa a poc a poc.
- **Precauciones**: Atura't si el dolor augmenta o no desapareix en descansar.
- **Carga por defecto**: 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana
- **Etiquetas**: quàdriceps, força
- **Se usa en**: T02 Exercici terapèutic pròtesi de genoll (Fase 2); T04 Quist de Baker
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E07 · Mig esquat amb suport

- **Descripción**: De peu, agafat al respatller d'una cadira, doblega lleugerament els genolls com si t'anessis a asseure i torna a pujar.
- **Precauciones**: Els genolls no han de passar per davant de les puntes dels peus.
- **Carga por defecto**: 3 series de 10 repeticiones · descanso de 1 min · 4 días por semana
- **Etiquetas**: esquat, força
- **Se usa en**: T02 Exercici terapèutic pròtesi de genoll (Fase 2); T03 Exercici terapèutic artrosi de genoll
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E08 · Pujada a l'esglaó

- **Descripción**: Puja a un esglaó baix amb la cama treballada, estira-la del tot a dalt i baixa de manera controlada.
- **Precauciones**: Fes-ho al costat d'una barana o una paret per si perds l'equilibri.
- **Carga por defecto**: 3 series de 10 repeticiones · descanso de 1 min · 4 días por semana
- **Etiquetas**: funcional, força
- **Se usa en**: T02 Exercici terapèutic pròtesi de genoll (Fase 2); T05 Tendinopatia del tendó rotulià; T15 Esquinç de turmell (Fase 2)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E09 · Flexió de genoll de peu

- **Descripción**: De peu i agafat a un suport, doblega el genoll portant el taló cap a les natges i baixa a poc a poc.
- **Precauciones**: Mantén els genolls alineats i el tronc recte.
- **Carga por defecto**: 3 series de 12 repeticiones · descanso de 45 s · 4 días por semana
- **Etiquetas**: isquiotibials, força
- **Se usa en**: T02 Exercici terapèutic pròtesi de genoll (Fase 2)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E10 · Esquat isomètric a la paret

- **Descripción**: Recolza l'esquena a la paret i baixa fins a una flexió de genoll moderada. Mantén la posició.
- **Precauciones**: El dolor durant l'exercici ha de ser lleu i ha de desaparèixer en acabar.
- **Carga por defecto**: 5 series de 45 s · descanso de 1 min · 5 días por semana
- **Etiquetas**: isomètric, tendó
- **Se usa en**: T05 Tendinopatia del tendó rotulià
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E11 · Esquat en pla inclinat

- **Descripción**: De peu sobre una superfície inclinada (talons més alts que les puntes), baixa lentament amb una cama i puja amb les dues.
- **Precauciones**: Fase de baixada lenta (3 segons). No el facis el dia següent d'un partit o entrenament intens.
- **Carga por defecto**: 3 series de 15 repeticiones · descanso de 90 s · 3 días por semana
- **Etiquetas**: excèntric, tendó
- **Se usa en**: T05 Tendinopatia del tendó rotulià
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E12 · Estirament d'isquiotibials

- **Descripción**: Assegut amb una cama estirada, inclina el tronc endavant amb l'esquena recta fins a notar estirament darrere la cuixa.
- **Precauciones**: Ha de ser un estirament agradable, no dolorós. No facis rebots.
- **Carga por defecto**: 3 series de 30 s · descanso de 15 s · 7 días por semana
- **Etiquetas**: estirament, isquiotibials
- **Se usa en**: T03 Exercici terapèutic artrosi de genoll; T04 Quist de Baker; T05 Tendinopatia del tendó rotulià
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E13 · Estirament de bessons a la paret

- **Descripción**: Davant d'una paret, porta una cama enrere amb el taló a terra i el genoll estirat, i inclina el cos endavant.
- **Precauciones**: El taló de darrere no s'ha d'aixecar.
- **Carga por defecto**: 3 series de 30 s · descanso de 15 s · 7 días por semana
- **Etiquetas**: estirament, bessons
- **Se usa en**: T04 Quist de Baker; T14 Esquinç de turmell (Fase 1); T16 Fasciïtis plantar
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E14 · Elevació de talons

- **Descripción**: De peu i agafat a un suport, puja de puntetes i baixa a poc a poc.
- **Precauciones**: Comença amb els dos peus abans de fer-ho amb un de sol.
- **Carga por defecto**: 3 series de 15 repeticiones · descanso de 45 s · 5 días por semana
- **Etiquetas**: bessons, força
- **Se usa en**: T02 Exercici terapèutic pròtesi de genoll (Fase 2); T15 Esquinç de turmell (Fase 2); T16 Fasciïtis plantar
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E15 · Equilibri monopodal

- **Descripción**: Mantén l'equilibri sobre una cama. Quan et resulti fàcil, prova-ho amb els ulls tancats.
- **Precauciones**: Fes-ho a prop d'una paret o una cadira per poder recolzar-te.
- **Carga por defecto**: 3 series de 30 s · descanso de 30 s · 7 días por semana
- **Etiquetas**: equilibri, propiocepció
- **Se usa en**: T02 Exercici terapèutic pròtesi de genoll (Fase 2); T15 Esquinç de turmell (Fase 2)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E16 · Pont de glutis

- **Descripción**: Estirat d'esquena amb els genolls doblegats, aixeca la pelvis fins a alinear espatlles, malucs i genolls.
- **Precauciones**: No arquegis la zona lumbar; l'esforç ha de ser dels glutis.
- **Carga por defecto**: 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana
- **Etiquetas**: glutis, força
- **Se usa en**: T03 Exercici terapèutic artrosi de genoll; T06 Exercici terapèutic artrosi de maluc; T07 Exercici terapèutic pròtesi de maluc (Fase 1); T13 Lumbàlgia inespecífica; T18 Bursitis trocantèria (en revisió) — sin publicar
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E17 · Obertura en petxina

- **Descripción**: Estirat de costat amb els genolls doblegats i els peus junts, obre el genoll de dalt sense moure la pelvis.
- **Precauciones**: La pelvis ha de quedar quieta: no giris el tronc enrere.
- **Carga por defecto**: 3 series de 15 repeticiones · descanso de 45 s · 5 días por semana
- **Etiquetas**: glutis, maluc
- **Se usa en**: T06 Exercici terapèutic artrosi de maluc; T18 Bursitis trocantèria (en revisió) — sin publicar
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E18 · Abducció de maluc estirat de costat

- **Descripción**: Estirat de costat amb la cama de sota doblegada, aixeca la cama de dalt estirada uns 30 cm i baixa a poc a poc.
- **Precauciones**: La punta del peu mira endavant, no cap amunt.
- **Carga por defecto**: 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana
- **Etiquetas**: glutis, maluc
- **Se usa en**: T06 Exercici terapèutic artrosi de maluc
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E19 · Estirament del psoes

- **Descripción**: Amb un genoll a terra i l'altre peu davant, porta la pelvis endavant fins a notar estirament a la part davantera del maluc.
- **Precauciones**: Posa un coixí sota el genoll de terra. No arquegis l'esquena.
- **Carga por defecto**: 3 series de 30 s · descanso de 15 s · 7 días por semana
- **Etiquetas**: estirament, maluc
- **Se usa en**: T06 Exercici terapèutic artrosi de maluc
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E20 · Pèndol de Codman

- **Descripción**: Inclinat endavant i recolzat amb el braç sa, deixa penjar el braç afectat i fes-lo balancejar suaument en cercles petits.
- **Precauciones**: El moviment ve del balanceig del cos, no de la força del braç.
- **Carga por defecto**: 2 series de 1 min · 7 días por semana
- **Etiquetas**: mobilitat, espatlla
- **Se usa en**: T08 Tendinopatia del manegot dels rotadors; T09 Espatlla rígida (capsulitis adhesiva)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E21 · Lliscament a la paret

- **Descripción**: De cara a la paret, fes lliscar les mans amunt tant com puguis sense dolor i torna a baixar.
- **Precauciones**: No aixequis les espatlles cap a les orelles.
- **Carga por defecto**: 2 series de 10 repeticiones · descanso de 30 s · 7 días por semana
- **Etiquetas**: mobilitat, espatlla
- **Se usa en**: T08 Tendinopatia del manegot dels rotadors; T09 Espatlla rígida (capsulitis adhesiva)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E22 · Rotació externa amb banda elàstica

- **Descripción**: Amb el colze enganxat al cos i doblegat a 90 graus, separa l'avantbraç cap enfora estirant la banda.
- **Precauciones**: Comença amb una banda de poca resistència.
- **Carga por defecto**: 3 series de 12 repeticiones · descanso de 45 s · 4 días por semana
- **Etiquetas**: manegot dels rotadors, força
- **Se usa en**: T08 Tendinopatia del manegot dels rotadors
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E23 · Retracció escapular

- **Descripción**: Assegut o de peu amb l'esquena recta, junta els omòplats cap enrere i avall, mantén i relaxa.
- **Precauciones**: No aixequis les espatlles.
- **Carga por defecto**: 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana
- **Etiquetas**: postura, escàpula
- **Se usa en**: T08 Tendinopatia del manegot dels rotadors; T12 Cervicàlgia mecànica
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E24 · Estirament posterior d'espatlla

- **Descripción**: Porta el braç estirat per davant del pit i ajuda't amb l'altra mà a acostar-lo al cos.
- **Precauciones**: Estirament suau, sense dolor punxant.
- **Carga por defecto**: 3 series de 30 s · descanso de 15 s · 7 días por semana
- **Etiquetas**: estirament, espatlla
- **Se usa en**: T09 Espatlla rígida (capsulitis adhesiva)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E25 · Excèntric d'extensors del canell

- **Descripción**: Amb l'avantbraç recolzat i un pes lleuger, ajuda't amb l'altra mà a pujar el canell i baixa'l lentament tu sol.
- **Precauciones**: Molèstia lleu acceptable; dolor intens, no.
- **Carga por defecto**: 3 series de 15 repeticiones · descanso de 1 min · 5 días por semana
- **Etiquetas**: excèntric, tendó
- **Se usa en**: T10 Epicondilitis (colze de tennista)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E26 · Estirament d'extensors del canell

- **Descripción**: Amb el colze estirat i el palmell mirant avall, doblega el canell amb l'ajuda de l'altra mà.
- **Precauciones**: Sense rebots.
- **Carga por defecto**: 3 series de 30 s · descanso de 15 s · 7 días por semana
- **Etiquetas**: estirament, canell
- **Se usa en**: T10 Epicondilitis (colze de tennista)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E27 · Prensió amb pilota tova

- **Descripción**: Prem una pilota tova amb tota la mà, mantén uns segons i relaxa.
- **Precauciones**: No forcis si apareix formigueig als dits.
- **Carga por defecto**: 3 series de 10 repeticiones · mantener 3 s · descanso de 30 s · 5 días por semana
- **Etiquetas**: prensió, mà
- **Se usa en**: T10 Epicondilitis (colze de tennista); T11 Rehabilitació després de fractura de canell
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E28 · Pronosupinació amb pes lleuger

- **Descripción**: Amb el colze a 90 graus i un pes lleuger a la mà, gira el palmell amunt i avall a poc a poc.
- **Precauciones**: Comença sense pes.
- **Carga por defecto**: 3 series de 12 repeticiones · descanso de 45 s · 5 días por semana
- **Etiquetas**: avantbraç, mobilitat
- **Se usa en**: T10 Epicondilitis (colze de tennista); T11 Rehabilitació després de fractura de canell
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E29 · Lliscaments tendinosos dels dits

- **Descripción**: Passa per les posicions de mà oberta, ganxo, puny i puny recte, de manera lenta.
- **Precauciones**: Sense forçar les articulacions.
- **Carga por defecto**: 2 series de 10 repeticiones · 7 días por semana
- **Etiquetas**: dits, mobilitat
- **Se usa en**: T11 Rehabilitació després de fractura de canell
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E30 · Flexoextensió activa del canell

- **Descripción**: Amb l'avantbraç recolzat a la taula i la mà fora, mou el canell amunt i avall tant com puguis sense dolor.
- **Precauciones**: Moviment lent.
- **Carga por defecto**: 2 series de 15 repeticiones · descanso de 30 s · 7 días por semana
- **Etiquetas**: canell, mobilitat
- **Se usa en**: T11 Rehabilitació després de fractura de canell
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E31 · Retracció cervical

- **Descripción**: Assegut amb l'esquena recta, porta el cap enrere com si fessis «doble papada», sense mirar avall.
- **Precauciones**: Si apareix formigueig als braços, atura't i consulta.
- **Carga por defecto**: 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana
- **Etiquetas**: postura, coll
- **Se usa en**: T12 Cervicàlgia mecànica
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E32 · Rotació cervical activa

- **Descripción**: Gira el cap a poc a poc cap a un costat i després cap a l'altre, fins on puguis sense dolor.
- **Precauciones**: Mai de manera brusca.
- **Carga por defecto**: 2 series de 10 repeticiones · 7 días por semana
- **Etiquetas**: mobilitat, coll
- **Se usa en**: T12 Cervicàlgia mecànica
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E33 · Estirament del trapezi superior

- **Descripción**: Inclina el cap cap a un costat i ajuda't suaument amb la mà del mateix costat.
- **Precauciones**: Estirament suau. Mantén l'espatlla contrària avall.
- **Carga por defecto**: 3 series de 30 s · descanso de 15 s · 7 días por semana
- **Etiquetas**: estirament, coll
- **Se usa en**: T12 Cervicàlgia mecànica
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E34 · Basculació pèlvica

- **Descripción**: Estirat d'esquena amb els genolls doblegats, aplana la zona lumbar contra el terra i relaxa.
- **Precauciones**: Respira amb normalitat.
- **Carga por defecto**: 3 series de 10 repeticiones · mantener 5 s · descanso de 30 s · 7 días por semana
- **Etiquetas**: lumbar, control motor
- **Se usa en**: T13 Lumbàlgia inespecífica
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E35 · Gat i camell

- **Descripción**: A quatre grapes, arrodoneix l'esquena cap amunt i després deixa-la baixar suaument.
- **Precauciones**: Moviment lent, dins del rang sense dolor.
- **Carga por defecto**: 2 series de 10 repeticiones · 7 días por semana
- **Etiquetas**: lumbar, mobilitat
- **Se usa en**: T13 Lumbàlgia inespecífica
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E36 · Genolls al pit

- **Descripción**: Estirat d'esquena, porta els genolls cap al pit amb l'ajuda de les mans i mantén.
- **Precauciones**: Si irradia dolor a la cama, atura't.
- **Carga por defecto**: 3 series de 30 s · descanso de 15 s · 7 días por semana
- **Etiquetas**: lumbar, estirament
- **Se usa en**: T13 Lumbàlgia inespecífica
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E37 · Quadrupèdia alterna

- **Descripción**: A quatre grapes, estira alhora un braç i la cama contrària mantenint l'esquena quieta.
- **Precauciones**: L'esquena no s'ha de girar ni arquejar.
- **Carga por defecto**: 3 series de 8 repeticiones · mantener 3 s · descanso de 45 s · 5 días por semana
- **Etiquetas**: lumbar, estabilitat
- **Se usa en**: T13 Lumbàlgia inespecífica
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E38 · Alfabet amb el turmell

- **Descripción**: Assegut amb la cama a l'aire, «escriu» les lletres de l'alfabet amb la punta del peu.
- **Precauciones**: Mou només el turmell, no tota la cama.
- **Carga por defecto**: 2 series · 7 días por semana
- **Etiquetas**: turmell, mobilitat
- **Se usa en**: T14 Esquinç de turmell (Fase 1)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E39 · Eversió amb banda elàstica

- **Descripción**: Assegut, amb una banda al voltant del peu, gira la planta del peu cap enfora contra la resistència.
- **Precauciones**: Comença amb una banda suau.
- **Carga por defecto**: 3 series de 12 repeticiones · descanso de 45 s · 4 días por semana
- **Etiquetas**: turmell, força
- **Se usa en**: T15 Esquinç de turmell (Fase 2)
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E40 · Arrugar la tovallola amb els dits

- **Descripción**: Assegut amb el peu sobre una tovallola, arruga-la cap a tu fent servir només els dits.
- **Precauciones**: Sense rampes: si apareixen, descansa.
- **Carga por defecto**: 3 series de 10 repeticiones · descanso de 30 s · 5 días por semana
- **Etiquetas**: peu, força
- **Se usa en**: T14 Esquinç de turmell (Fase 1); T16 Fasciïtis plantar
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E41 · Estirament de la fàscia plantar

- **Descripción**: Assegut, agafa els dits del peu i estira'ls cap a tu fins a notar estirament a la planta.
- **Precauciones**: Molt útil al matí, abans de les primeres passes.
- **Carga por defecto**: 3 series de 30 s · descanso de 15 s · 7 días por semana
- **Etiquetas**: peu, estirament
- **Se usa en**: T16 Fasciïtis plantar
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

#### E42 · Massatge plantar amb pilota

- **Descripción**: Assegut, fes rodar una pilota sota la planta del peu des del taló fins als dits.
- **Precauciones**: Pressió moderada.
- **Carga por defecto**: 1 serie de 2 min · 7 días por semana
- **Etiquetas**: peu, automassatge
- **Se usa en**: T16 Fasciïtis plantar
- **Vídeo**: falta (hoy es un vídeo genérico de marcador de posición, con subtítulos que solo dicen que es de demostración)

☐ Aprobado · ☐ Aprobado con cambios · ☐ Retirar

**Correcciones:**

## 6. Cuestionario final (versión 1)

El paciente lo responde al acabar la última fase del plan. Con las respuestas, el fisioterapeuta decide si da el tratamiento por acabado, si sigue o si lo cambia. Título: «Com ha anat el tractament?».

El cuestionario está en catalán, castellano e inglés.

| #   | Pregunta (catalán)                                                        | Pregunta (castellano)                                                        | Pregunta (inglés)                                                                     | Respuesta                                            | Obligatoria | Revisión       |
| --- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------- | ----------- | -------------- |
| 1   | Quant dolor tens ara?                                                     | ¿Cuánto dolor tienes ahora?                                                  | How much pain do you have now?                                                        | Escala de 1 («Gens») a 10 («Molt»)                   | Sí          | ☐ Sí ☐ Cambiar |
| 2   | Quant et limita la lesió en les activitats del dia a dia?                 | ¿Cuánto te limita la lesión en las actividades del día a día?                | How much does the injury limit your everyday activities?                              | Escala de 1 («Gens») a 10 («Molt»)                   | Sí          | ☐ Sí ☐ Cambiar |
| 3   | Quant has millorat?                                                       | ¿Cuánto has mejorado?                                                        | How much have you improved?                                                           | Escala de 1 («Gens») a 10 («Molt»)                   | Sí          | ☐ Sí ☐ Cambiar |
| 4   | Quina és la teva satisfacció amb Fisiorecuperación?                       | ¿Cuál es tu satisfacción con Fisiorecuperación?                              | How satisfied are you with Fisiorecuperación?                                         | Escala de 1 («Gens satisfet») a 10 («Molt satisfet») | Sí          | ☐ Sí ☐ Cambiar |
| 5   | Has necessitat visites presencials durant el tractament?                  | ¿Has necesitado visitas presenciales durante el tratamiento?                 | Have you needed in-person visits during the treatment?                                | Sí / no                                              | Sí          | ☐ Sí ☐ Cambiar |
| 6   | Has buscat informació sobre la lesió en altres llocs (internet, xarxes…)? | ¿Has buscado información sobre la lesión en otros sitios (internet, redes…)? | Have you looked for information about the injury elsewhere (internet, social media…)? | Sí / no                                              | Sí          | ☐ Sí ☐ Cambiar |
| 7   | Què milloraries de l'app?                                                 | ¿Qué mejorarías de la app?                                                   | What would you improve in the app?                                                    | Texto libre (hasta 2000 caracteres)                  | No          | ☐ Sí ☐ Cambiar |

**Correcciones:**

## 7. Valoración clínica (RF-BO-5)

La hace el fisioterapeuta en el backoffice: una inicial, las de seguimiento y una final. La comparativa enfrenta la inicial con la última.

| Apartado                          | Qué se registra                                                                                                  | Revisión       |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------- |
| Balance articular                 | Articulación, movimiento, lado (izquierdo, derecho o los dos) y grados (de 0 a 360). Hasta 30 filas              | ☐ Sí ☐ Cambiar |
| Balance muscular                  | Músculo, lado y grado en la escala de Daniels (de 0, sin contracción, a 5, fuerza normal). Hasta 30 filas        | ☐ Sí ☐ Cambiar |
| Dolor                             | De 1 (nada) a 10 (el peor imaginable)                                                                            | ☐ Sí ☐ Cambiar |
| Afectación en la vida diaria      | De 1 (nada) a 10 (total)                                                                                         | ☐ Sí ☐ Cambiar |
| Escala específica de la patología | Nombre (p. ej., KOOS, Lysholm, DASH), puntuación, puntuación máxima y si una puntuación más alta es mejor o peor | ☐ Sí ☐ Cambiar |
| Adherencia                        | Días por semana que hace los ejercicios (de 0 a 50) y dudas sobre los ejercicios (de 1, ninguna, a 10, muchas)   | ☐ Sí ☐ Cambiar |
| Saturación                        | Necesidad de una cita presencial y búsqueda de información fuera de Fisiorecuperación (de 1, nada, a 10, mucha)  | ☐ Sí ☐ Cambiar |
| Solo en la valoración final       | Satisfacción y mejora percibida (de 1 a 10)                                                                      | ☐ Sí ☐ Cambiar |

**En la comparativa**, un valor más bajo es una mejora en el dolor, la afectación en la vida diaria, las dudas, la necesidad de cita presencial y la búsqueda de información fuera. En la escala específica depende de la escala; en el resto, un valor más alto es una mejora.

**Pregunta abierta**: la adherencia admite hasta 50. Si se cuentan días, el máximo debería ser 7; si se cuentan sesiones, hay que cambiar el texto.

**Correcciones:**

## 8. Respuestas rápidas del chat

Mensajes que el fisioterapeuta puede enviar con un clic desde el chat del backoffice. Se inserta la versión del idioma del paciente. La administración los cambia en el backoffice (Administració → Respostes ràpides).

| Título (ca / es / en)                                                           | Mensaje en catalán                                                                                                           | En castellano                                                                                                           | En inglés                                                                                                                             | Revisión       |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Benvinguda / Bienvenida / Welcome                                               | «Hola! Sóc el teu fisioterapeuta. Explica’m com et trobes i en què et puc ajudar.»                                           | «¡Hola! Soy tu fisioterapeuta. Cuéntame cómo te encuentras y en qué puedo ayudarte.»                                    | «Hello! I’m your physiotherapist. Tell me how you are feeling and how I can help you.»                                                | ☐ Sí ☐ Cambiar |
| Gel després de la sessió / Hielo después de la sesión / Ice after the session   | «Després de la sessió, posa’t gel 15 minuts a la zona, amb una tovallola entre el gel i la pell.»                            | «Después de la sesión, ponte hielo 15 minutos en la zona, con una toalla entre el hielo y la piel.»                     | «After the session, put ice on the area for 15 minutes, with a towel between the ice and your skin.»                                  | ☐ Sí ☐ Cambiar |
| Dolor durant un exercici / Dolor durante un ejercicio / Pain during an exercise | «Si un exercici et fa mal (més de 4 sobre 10), atura’t, descansa i prova’l amb menys recorregut. Si continua, explica-m’ho.» | «Si un ejercicio te duele (más de 4 sobre 10), para, descansa y pruébalo con menos recorrido. Si continúa, cuéntamelo.» | «If an exercise hurts (more than 4 out of 10), stop, rest and try it with a smaller range of movement. If it keeps hurting, tell me.» | ☐ Sí ☐ Cambiar |
| Visita presencial / Visita presencial / In-person visit                         | «Per valorar-ho bé, et recomano una visita presencial. Et trucarem per concretar-la.»                                        | «Para valorarlo bien, te recomiendo una visita presencial. Te llamaremos para concretarla.»                             | «To assess it properly, I recommend an in-person visit. We will call you to arrange it.»                                              | ☐ Sí ☐ Cambiar |

**Correcciones:**

## Firma

| Revisado por | Nº de colegiado | Fecha | Firma |
| ------------ | --------------- | ----- | ----- |
|              |                 |       |       |
|              |                 |       |       |
