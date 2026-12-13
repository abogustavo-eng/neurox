import {todayKey,dayShift} from './shared.js';

// Plantilla inicial compartida. Las fechas se calculan en el dispositivo.
export const language='es';
export const device='el iPhone';
export const iphoneAccess = null;
export const alarmDays=[];
export const guide={
  "agendaTitle": "Organizar mi semana",
  "agendaNotes": [
    "La agenda incluye una práctica de ejemplo. Ajusta el horario, la duración y los días, o importa el plan guardado en tu otro dispositivo."
  ],
  "restLabel": "He revisado mis horarios de descanso.",
  "restNote": "Revisa las horas propuestas en función de tu semana.",
  "goals": [
    [
      "Práctica",
      "Elegir una actividad y un mínimo que pueda mantener."
    ],
    [
      "Revisión",
      "Revisar qué me ayuda y adaptar las próximas sesiones."
    ]
  ],
  "stageNotes": [
    "Puedes cambiar las fechas de revisión según tu calendario."
  ],
  "yogaTitle": "Preparación de una práctica guiada",
  "yogaItems": [
    "Tipo de curso",
    "Escuela o lugar",
    "Requisitos de ingreso",
    "Práctica guiada",
    "Idioma del curso"
  ],
  "movementNote": "Elige la práctica que te corresponda y registra cómo te sientes.",
  "rewardTopics": [
    "arte",
    "naturaleza",
    "historia de la ciencia",
    "música"
  ],
  "wakePattern": "Buenos días, {nombre}. Elige el primer paso de hoy.",
  "warmup": null
};

export function seed(habit,allDays) {
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const startDate=todayKey(zone);
  const stageStarts=[28,84,168].map(days=>dayShift(startDate,days));
  return {
    name:'Mi perfil',zone,startDate,stageStarts,
    bedTimes:allDays.map(()=>'23:00'),wakeTimes:allDays.map(()=>'07:30'),
    awakeMinutes:null,lateBedConfirmed:false,
    plan:[habit('practica','Mi práctica','12:15','12:25','general','Dedicar un minuto a mi práctica')]
  };
}

export const personalUpdate=null;
