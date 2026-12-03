import { AppointmentStatus, PrescriptionStatus, ReminderStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/errorHandler';

export type AiResponseStyle = 'Simple' | 'Detailed' | 'Professional';
export type AiLanguage = 'English' | 'Tamil' | 'Hindi';

export interface AiQueryInput {
  message: string;
  responseStyle?: AiResponseStyle;
  language?: AiLanguage;
  medicalRecordId?: string;
  conversationHistory?: Array<{ sender: string; text: string }>;
}

export interface AiQueryResult {
  reply: string;
  isEmergency: boolean;
  category: string;
  suggestedQuestions: string[];
  attachedRecord: {
    id: string;
    title: string;
    type: string;
    recordDate: string;
  } | null;
}

const EMERGENCY_KEYWORDS = [
  'chest pain',
  'heart attack',
  'difficulty breathing',
  'shortness of breath',
  'cant breathe',
  "can't breathe",
  'unconscious',
  'passed out',
  'fainted',
  'stroke',
  'slurred speech',
  'face drooping',
  'severe bleeding',
  'heavy bleeding',
  'coughing blood',
  'anaphylaxis',
  'throat swelling',
  'suicidal',
  'self harm',
  'seizure',
  'overdose',
];

interface MedicalTermEntry {
  key: string;
  title: string;
  aliases: string[];
  simple: string;
  detailed: string;
  clinical: string;
  normalRange?: string;
}

const MEDICAL_TERMS: MedicalTermEntry[] = [
  {
    key: 'hypertension',
    title: 'Hypertension (High Blood Pressure)',
    aliases: ['hypertension', 'blood pressure', 'high bp', 'bp reading', 'systolic', 'diastolic'],
    simple:
      'Hypertension means the force of blood pushing against your artery walls stays consistently higher than ideal. Over time, keeping blood pressure controlled protects your heart, brain, kidneys, and blood vessels.',
    detailed:
      'Blood pressure is recorded as systolic (pressure when the heart contracts) over diastolic (pressure when the heart relaxes between beats). Consistently elevated readings increase arterial workload and cardiovascular risk.',
    clinical:
      'Systemic arterial hypertension is defined clinically by persistently elevated systolic blood pressure (>=130-140 mmHg depending on guideline threshold) and/or diastolic blood pressure (>=80-90 mmHg) across serial resting measurements.',
    normalRange: 'Typical resting target: < 120/80 mmHg (individualized by your clinician)',
  },
  {
    key: 'hba1c',
    title: 'HbA1c (Glycated Hemoglobin)',
    aliases: ['hba1c', 'a1c', 'glycated hemoglobin', 'blood sugar average', 'glucose average'],
    simple:
      'HbA1c shows your average blood sugar level over the past 2 to 3 months. Unlike a single finger-prick glucose check, it reflects longer-term blood sugar trends.',
    detailed:
      'Glucose in the bloodstream attaches to hemoglobin inside red blood cells. Because red blood cells circulate for roughly 90-120 days, the percentage of glycated hemoglobin gives a reliable 3-month glycemic average.',
    clinical:
      'Hemoglobin A1c (HbA1c) quantifies the percentage of beta-chain N-terminal valine hemoglobin glycation and correlates with mean plasma glucose over the preceding 8-12 weeks.',
    normalRange: 'Normal: < 5.7% | Prediabetes: 5.7%-6.4% | Diabetes range: >= 6.5%',
  },
  {
    key: 'ecg',
    title: 'Electrocardiogram (ECG / EKG)',
    aliases: ['ecg', 'ekg', 'electrocardiogram', 'heart rhythm test', 'sinus rhythm'],
    simple:
      'An ECG is a quick, painless test that records the electrical signals of your heart to check its rhythm, rate, and conduction.',
    detailed:
      'Surface electrodes placed on the chest and limbs trace P waves, QRS complexes, and T waves. Clinicians review ECGs for arrhythmias, conduction delays, ischemia, or chamber strain.',
    clinical:
      'A 12-lead surface electrocardiogram captures cardiac depolarization and repolarization vectors across limb and precordial leads to evaluate rate, axis, intervals (PR, QRS, QTc), and ST-T segment morphology.',
    normalRange: 'Resting adult sinus rate: 60-100 bpm',
  },
  {
    key: 'lipid',
    title: 'Lipid Panel (Cholesterol & Triglycerides)',
    aliases: ['lipid', 'cholesterol', 'ldl', 'hdl', 'triglycerides', 'dyslipidemia'],
    simple:
      'A lipid panel measures fats in your blood: LDL ("bad" cholesterol that can build up in arteries), HDL ("good" cholesterol that helps clear excess fats), and triglycerides.',
    detailed:
      'Lipid profiling typically reports Total Cholesterol, LDL-C, HDL-C, VLDL, and Triglycerides. Together with blood pressure and glucose, it guides cardiovascular prevention.',
    clinical:
      'Fasting or non-fasting serum lipid panels quantify lipoprotein fractions (LDL-C, HDL-C, non-HDL-C) and serum triglycerides for atherosclerotic cardiovascular disease (ASCVD) risk stratification.',
    normalRange: 'Desirable Total Cholesterol: < 200 mg/dL | Typical LDL target: < 100 mg/dL (lower if high risk)',
  },
  {
    key: 'cbc',
    title: 'Complete Blood Count (CBC)',
    aliases: ['cbc', 'complete blood count', 'hemoglobin', 'wbc', 'platelet', 'platelets', 'rbc', 'anemia'],
    simple:
      'A CBC checks the main cells in your blood: red blood cells/hemoglobin (carry oxygen), white blood cells (fight infection), and platelets (help blood clot).',
    detailed:
      'Complete Blood Count evaluates oxygen-carrying capacity (hemoglobin, hematocrit, MCV), immune response (total WBC and differential), and clotting cells (platelets).',
    clinical:
      'Automated hematology CBC with 5-part differential assesses erythropoietic indices (Hb, RBC, Hct, MCV, MCH), leukocytic subsets (neutrophils, lymphocytes, monocytes, eosinophils), and thrombocyte count.',
    normalRange: 'Adults vary by sex/lab reference range — compare directly with the reference range printed on your report',
  },
  {
    key: 'kidney',
    title: 'Kidney Function (Creatinine & eGFR)',
    aliases: ['creatinine', 'egfr', 'kidney function', 'renal', 'bun', 'urea'],
    simple:
      'Creatinine is a normal muscle waste product filtered by the kidneys. Combined with age and sex, it calculates eGFR — a percentage-like score of how well your kidneys filter blood.',
    detailed:
      'Serum creatinine and estimated Glomerular Filtration Rate (eGFR) help track hydration, kidney filtration efficiency, and safe dosing for certain medicines.',
    clinical:
      'Serum creatinine combined with CKD-EPI estimation yields eGFR (mL/min/1.73m^2) to stage renal clearance alongside blood urea nitrogen (BUN) and urine albumin-to-creatinine ratio (uACR).',
    normalRange: 'Typical adult eGFR: >= 90 mL/min/1.73m^2 | Serum Creatinine ~0.6-1.3 mg/dL',
  },
  {
    key: 'thyroid',
    title: 'Thyroid Profile (TSH, T3, T4)',
    aliases: ['tsh', 'thyroid', 'hypothyroid', 'hyperthyroid', 't3', 't4', 'levothyroxine'],
    simple:
      'TSH is a messenger hormone from your brain that tells your thyroid gland how fast or slow to run your body metabolism. High TSH often means an underactive thyroid; very low TSH can mean an overactive thyroid.',
    detailed:
      'Thyroid panels measure TSH along with Free T4 and sometimes T3 to diagnose hypothyroidism or hyperthyroidism and monitor thyroid medication doses.',
    clinical:
      'Thyroid-stimulating hormone (TSH) serves as the primary pituitary feedback biomarker of hypothalamic-pituitary-thyroid axis homeostasis, interpreted alongside free thyroxine (FT4).',
    normalRange: 'Typical TSH lab reference: ~0.4-4.0 mIU/L (check your lab sheet)',
  },
  {
    key: 'liver',
    title: 'Liver Function Tests (ALT, AST, Bilirubin)',
    aliases: ['lft', 'liver', 'alt', 'ast', 'sgpt', 'sgot', 'bilirubin', 'alkaline phosphatase'],
    simple:
      'ALT and AST are enzymes mostly found inside liver cells, while bilirubin comes from normal red blood cell turnover processed by the liver. Elevated levels prompt a closer look at medicines, fatty liver, or inflammation.',
    detailed:
      'Liver function panels check hepatocellular enzymes (AST/ALT), cholestatic markers (ALP, GGT, Bilirubin), and synthetic function (Albumin).',
    clinical:
      'Hepatic biochemical panel assesses hepatocellular integrity (ALT/SGPT, AST/SGOT), biliary patency (ALP, direct/indirect bilirubin), and protein synthesis (serum albumin, INR).',
  },
  {
    key: 'spo2',
    title: 'Oxygen Saturation (SpO2) & Heart Rate',
    aliases: ['spo2', 'oxygen', 'pulse', 'heart rate', 'tachycardia', 'bradycardia', 'bmi'],
    simple:
      'SpO2 measures the percentage of oxygen carried by your red blood cells using a finger clip sensor. Resting heart rate counts how many times your heart beats in one minute.',
    detailed:
      'Pulse oximetry estimates peripheral arterial oxygen saturation, while pulse rate tracks cardiac beats per minute at rest or during recovery.',
    clinical:
      'Peripheral capillary oxygen saturation (SpO2) reflects oxyhemoglobin fraction; sustained values < 94% (< 90% acute hypoxemia) warrant prompt medical evaluation.',
    normalRange: 'Typical healthy SpO2: 95%-100% | Resting pulse: 60-100 bpm',
  },
];

function matchesTermWord(text: string, alias: string): boolean {
  const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text);
}

function formatDateShort(date?: Date | string | null): string {
  if (!date) return 'N/A';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getLanguagePrefix(language: AiLanguage, isEmergency: boolean): string {
  if (language === 'Tamil') {
    return isEmergency
      ? '**அவசர மருத்துவ எச்சரிக்கை:** உடனடியாக அவசர உதவி (108) அல்லது அருகிலுள்ள மருத்துவமனையை அணுகவும்.\n\n'
      : '**மருத்துவ AI உதவியாளர் குறிப்பு (தமிழ் சுருக்கம்):** கீழே உள்ள வழிகாட்டுதல் உங்கள் பதிவுகளின் அடிப்படையில் தொகுக்கப்பட்டுள்ளது.\n\n';
  }
  if (language === 'Hindi') {
    return isEmergency
      ? '**आपातकालीन चिकित्सा चेतावनी:** कृपया तुरंत आपातकालीन सेवा (108) या निकटतम अस्पताल से संपर्क करें।\n\n'
      : '**क्लिनिकल AI सहायक सारांश (हिंदी):** नीचे दी गई जानकारी आपके स्वास्थ्य रिकॉर्ड के आधार पर तैयार की गई है।\n\n';
  }
  return '';
}

function localizeFooter(language: AiLanguage, style: AiResponseStyle): string {
  if (language === 'Tamil') {
    return '\n\n*குறிப்பு: இது தகவல் வழிகாட்டுதல் மட்டுமே; மருத்துவரின் நேரடி ஆலோசனைக்கு மாற்றல்ல.*';
  }
  if (language === 'Hindi') {
    return '\n\n*नोट: यह केवल जानकारी के लिए है और आपके डॉक्टर की सलाह का विकल्प नहीं है।*';
  }
  if (style === 'Professional') {
    return '\n\n*Educational summary grounded in your stored profile; confirm clinical decisions with your treating clinician.*';
  }
  return '';
}

function parseMetricsSafely(metricsJson?: string | null): Array<[string, string]> {
  if (!metricsJson) return [];
  try {
    const parsed = JSON.parse(metricsJson);
    if (Array.isArray(parsed)) {
      return parsed
        .slice(0, 6)
        .map((item: any, idx: number) => [
          String(item?.name || item?.label || `Metric ${idx + 1}`),
          `${item?.value ?? ''} ${item?.unit ?? ''}`.trim(),
        ]);
    }
    if (parsed && typeof parsed === 'object') {
      return Object.entries(parsed)
        .slice(0, 6)
        .map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]);
    }
  } catch {
    return [];
  }
  return [];
}

export class AiAssistantService {
  private static async loadPatientContext(patientId: string, medicalRecordId?: string) {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const [
      patient,
      latestVitals,
      activeMedications,
      activePrescriptions,
      activeReminders,
      upcomingAppointments,
      recentAppointments,
      allergies,
      conditions,
      recentRecords,
      recentInsights,
      activePolicies,
      attachedRecord,
    ] = await Promise.all([
      prisma.patient.findUnique({
        where: { id: patientId },
        select: {
          id: true,
          fullName: true,
          gender: true,
          dateOfBirth: true,
          bloodGroup: true,
          heightCm: true,
          weightKg: true,
          criticalMedicalNotes: true,
          familyDoctor: true,
          preferredHospital: true,
          emergencyContactName: true,
          emergencyContactPhone: true,
        },
      }),
      prisma.vital.findMany({
        where: { patientId },
        orderBy: { recordedAt: 'desc' },
        take: 3,
      }),
      prisma.patientMedication.findMany({
        where: { patientId, status: 'active' },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.prescription.findMany({
        where: {
          patientId,
          status: {
            in: [
              PrescriptionStatus.CONFIRMED,
              PrescriptionStatus.ACTIVE,
              PrescriptionStatus.PHARMACY_ORDER_CREATED,
            ],
          },
        },
        include: {
          items: true,
          doctor: { select: { fullName: true, speciality: true, hospital: true } },
        },
        orderBy: { issuedAt: 'desc' },
        take: 4,
      }),
      prisma.reminder.findMany({
        where: { patientId, status: ReminderStatus.ACTIVE },
        orderBy: { scheduledTime: 'asc' },
        take: 10,
      }),
      prisma.appointment.findMany({
        where: {
          patientId,
          status: { in: [AppointmentStatus.CONFIRMED, AppointmentStatus.PENDING] },
          appointmentDate: { gte: startOfToday },
        },
        include: {
          doctor: { select: { fullName: true, speciality: true, hospital: true } },
        },
        orderBy: { appointmentDate: 'asc' },
        take: 5,
      }),
      prisma.appointment.findMany({
        where: { patientId },
        include: {
          doctor: { select: { fullName: true, speciality: true, hospital: true } },
        },
        orderBy: { appointmentDate: 'desc' },
        take: 3,
      }),
      prisma.patientAllergy.findMany({
        where: { patientId },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
      prisma.patientCondition.findMany({
        where: { patientId },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
      prisma.medicalRecord.findMany({
        where: { patientId },
        orderBy: { recordDate: 'desc' },
        take: 6,
      }),
      prisma.reportInsight.findMany({
        where: { patientId },
        orderBy: { createdAt: 'desc' },
        take: 4,
      }),
      prisma.insurancePolicy.findMany({
        where: { patientId, policyStatus: 'Active' },
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
        take: 3,
      }),
      medicalRecordId
        ? prisma.medicalRecord.findFirst({
            where: { id: medicalRecordId, patientId },
            include: { reportInsights: { take: 3, orderBy: { createdAt: 'desc' } } },
          })
        : Promise.resolve(null),
    ]);

    if (!patient) {
      throw new AppError('Patient profile not found', 404);
    }
    if (medicalRecordId && !attachedRecord) {
      throw new AppError('Selected medical record was not found for this patient', 404);
    }

    return {
      patient,
      latestVitals,
      activeMedications,
      activePrescriptions,
      activeReminders,
      upcomingAppointments,
      recentAppointments,
      allergies,
      conditions,
      recentRecords,
      recentInsights,
      activePolicies,
      attachedRecord,
    };
  }

  static async generateGroundedResponse(
    patientId: string,
    input: AiQueryInput
  ): Promise<AiQueryResult> {
    const rawMessage = (input.message || '').trim();
    if (!rawMessage) {
      throw new AppError('Message text is required', 400);
    }
    if (rawMessage.length > 4000) {
      throw new AppError('Message exceeds maximum length of 4000 characters', 400);
    }

    const style: AiResponseStyle = input.responseStyle || 'Simple';
    const language: AiLanguage = input.language || 'English';
    const ctx = await this.loadPatientContext(patientId, input.medicalRecordId);
    const q = rawMessage.toLowerCase();

    const firstName = ctx.patient.fullName?.split(' ')[0] || 'there';
    const latestVital = ctx.latestVitals[0] || null;
    const nextAppt = ctx.upcomingAppointments[0] || null;
    const recentAppt = ctx.recentAppointments[0] || null;
    const attachedMeta = ctx.attachedRecord
      ? {
          id: ctx.attachedRecord.id,
          title: ctx.attachedRecord.title,
          type: ctx.attachedRecord.type,
          recordDate: ctx.attachedRecord.recordDate.toISOString(),
        }
      : null;

    // Collect combined medication list (PatientMedication + confirmed prescription items fallback)
    const rxMedicines = ctx.activePrescriptions.flatMap((rx) =>
      rx.items.map((item) => ({
        name: item.medicineName,
        dosage: `${item.dosage} ${item.unit}`.trim(),
        frequency: item.frequency,
        source: rx.doctor?.fullName ? `Rx by Dr. ${rx.doctor.fullName}` : 'Active Prescription',
        remainingDoses: null as number | null,
      }))
    );

    const activeMedList =
      ctx.activeMedications.length > 0
        ? ctx.activeMedications.map((m) => ({
            name: m.name,
            dosage: `${m.dosage} ${m.unit}`.trim(),
            frequency: m.frequency,
            source: m.prescribedBy ? `Prescribed by ${m.prescribedBy}` : 'Active Schedule',
            remainingDoses: m.remainingDoses,
          }))
        : rxMedicines;

    const dueReminders = ctx.activeReminders.filter((r) => !r.isCompletedToday);

    const prefix = getLanguagePrefix(language, false);
    const footer = localizeFooter(language, style);

    const wrap = (
      body: string,
      category: string,
      suggestedQuestions: string[],
      isEmergency = false
    ): AiQueryResult => ({
      reply: `${isEmergency ? getLanguagePrefix(language, true) : prefix}${body}${isEmergency ? '' : footer}`,
      isEmergency,
      category,
      suggestedQuestions,
      attachedRecord: attachedMeta,
    });

    // 1. Emergency triage check (highest priority)
    if (EMERGENCY_KEYWORDS.some((kw) => q.includes(kw))) {
      const contactLine = ctx.patient.emergencyContactName
        ? `- **Saved Emergency Contact:** ${ctx.patient.emergencyContactName}${ctx.patient.emergencyContactPhone ? ` (${ctx.patient.emergencyContactPhone})` : ''}`
        : '- **Saved Emergency Contact:** Open SOS & Emergency to alert your designated contacts.';

      return wrap(
        [
          '**Urgent Emergency Guidance**',
          '',
          'Your message describes symptoms that can indicate a medical emergency and require immediate in-person evaluation.',
          '',
          '- **Call Emergency Services Immediately:** Dial **108** (or your local emergency number) or use the **SOS Alert** module right away.',
          '- **Do Not Drive Yourself:** Remain seated or resting safely while someone assists you.',
          '- **If Chest Pain or Breathing Distress:** Unlock your door if alone and avoid physical exertion until paramedics arrive.',
          contactLine,
        ].join('\n'),
        'emergency',
        ['Open SOS Emergency contacts', 'Prepare emergency summary for ER'],
        true
      );
    }

    // 2. Specific attached medical record analysis
    if (ctx.attachedRecord) {
      const rec = ctx.attachedRecord;
      const metrics = parseMetricsSafely(rec.metricsJson);
      const lines: string[] = [
        `**Record Review: ${rec.title}**`,
        '',
        `- **Category & Status:** ${rec.type} (${rec.status}) recorded on ${formatDateShort(rec.recordDate)}${rec.hospital ? ` at ${rec.hospital}` : ''}.`,
      ];

      if (rec.notes) {
        lines.push(`- **Clinician / Report Notes:** ${rec.notes}`);
      }
      if (metrics.length > 0) {
        lines.push('');
        lines.push('**Key Recorded Values**');
        metrics.forEach(([k, v]) => lines.push(`- **${k}:** ${v}`));
      }
      if (rec.reportInsights.length > 0) {
        lines.push('');
        lines.push('**Linked Clinical Insights**');
        rec.reportInsights.forEach((ins) => {
          lines.push(`- **${ins.title} (${ins.priority} priority):** ${ins.summary}`);
        });
      }
      if (ctx.allergies.length > 0 || activeMedList.length > 0) {
        lines.push('');
        lines.push('**Personal Context to Discuss With Your Doctor**');
        if (activeMedList.length > 0) {
          lines.push(
            `- **Current Medications (${activeMedList.length}):** ${activeMedList
              .slice(0, 4)
              .map((m) => `${m.name} (${m.dosage})`)
              .join(', ')}.`
          );
        }
        if (ctx.allergies.length > 0) {
          lines.push(
            `- **Documented Allergies:** ${ctx.allergies.map((a) => `${a.allergen} (${a.severity})`).join(', ')}.`
          );
        }
      }

      if (style !== 'Simple') {
        lines.push('');
        lines.push('**Suggested Questions for Your Follow-Up**');
        lines.push('- How do these findings compare with my previous baseline values?');
        lines.push('- Do my current medications or dosage timings need any adjustment based on this report?');
      }

      return wrap(lines.join('\n'), 'record_analysis', [
        'Prepare for Doctor Visit',
        'Explain a Medical Term',
        'Check my Health Snapshot',
      ]);
    }

    // 3. Conversational greetings / brief small talk
    const isGreeting =
      /^(hi|hello|hey|good morning|good afternoon|good evening|namaste|vanakkam|help|start|menu)[!.\s]*$/i.test(
        rawMessage
      ) || q === 'hello';
    if (isGreeting) {
      const bpText =
        latestVital?.systolicBp && latestVital?.diastolicBp
          ? `${latestVital.systolicBp}/${latestVital.diastolicBp} mmHg`
          : 'no BP logged yet';
      const apptText = nextAppt
        ? `${formatDateShort(nextAppt.appointmentDate)} at ${nextAppt.slotTime} with Dr. ${nextAppt.doctor?.fullName || 'Clinician'}`
        : 'none currently scheduled';

      return wrap(
        [
          `**Hello ${firstName} — How Can I Help Today?**`,
          '',
          `I am connected to your verified health profile so answers stay tailored to your actual records.`,
          '',
          `- **Latest Vitals:** BP ${bpText}${latestVital?.heartRate ? `, Heart Rate ${latestVital.heartRate} bpm` : ''}`,
          `- **Medications & Due Reminders:** ${activeMedList.length} active medication(s), ${dueReminders.length} reminder(s) pending today`,
          `- **Next Appointment:** ${apptText}`,
          `- **Saved Records:** ${ctx.recentRecords.length} recent record(s) available to attach or review`,
          '',
          'Ask me to explain any lab value or medical term, summarize a report (use the paperclip button to attach a record), review medicines, or build a tailored doctor-visit checklist.',
        ].join('\n'),
        'greeting',
        [
          'Check my Health Snapshot',
          'Prepare for Doctor Visit',
          'Tell me about my active medicines',
          'Explain HbA1c to me',
        ]
      );
    }

    // 4. "Explain a Medical Term" menu prompt or specific medical term lookup
    const matchedTerm = MEDICAL_TERMS.find((term) =>
      term.aliases.some((alias) => matchesTermWord(q, alias))
    );
    if (matchedTerm) {
      const explanation =
        style === 'Simple'
          ? matchedTerm.simple
          : style === 'Detailed'
          ? `${matchedTerm.simple}\n\n${matchedTerm.detailed}`
          : matchedTerm.clinical;

      const lines: string[] = [
        `**${matchedTerm.title}**`,
        '',
        explanation,
      ];

      if (matchedTerm.normalRange) {
        lines.push('');
        lines.push(`- **Reference Guide:** ${matchedTerm.normalRange}`);
      }

      // Correlate with real vitals when relevant
      if (matchedTerm.key === 'hypertension' && latestVital?.systolicBp && latestVital?.diastolicBp) {
        lines.push(
          `- **Your Latest Logged BP:** ${latestVital.systolicBp}/${latestVital.diastolicBp} mmHg (recorded ${formatDateShort(latestVital.recordedAt)}).`
        );
      } else if (matchedTerm.key === 'hba1c' && latestVital?.bloodSugar) {
        lines.push(
          `- **Your Latest Logged Blood Glucose:** ${latestVital.bloodSugar} mg/dL (recorded ${formatDateShort(latestVital.recordedAt)}).`
        );
      } else if (matchedTerm.key === 'spo2' && (latestVital?.oxygenSaturation || latestVital?.heartRate)) {
        lines.push(
          `- **Your Latest Logged Vitals:**${latestVital.oxygenSaturation ? ` SpO2 ${latestVital.oxygenSaturation}%` : ''}${latestVital.heartRate ? ` | Heart Rate ${latestVital.heartRate} bpm` : ''}.`
        );
      }

      return wrap(lines.join('\n'), 'medical_term', [
        'Explain HbA1c to me',
        'Explain Lipid Panel to me',
        'Explain Kidney Function (Creatinine)',
        'Check my Health Snapshot',
      ]);
    }

    if (
      q === 'explain a medical term' ||
      (q.includes('explain') && q.includes('medical term'))
    ) {
      const lines = [
        '**Medical Term & Lab Value Explainer**',
        '',
        'Tell me the exact term or abbreviation from your prescription or lab report (for example: **HbA1c**, **Creatinine / eGFR**, **Lipid Panel**, **TSH**, **CBC**, **ECG**, **ALT/AST**, or **Hypertension**).',
        '',
        '- **Common Lab Panels:** HbA1c, Lipid Profile (LDL/HDL/Triglycerides), CBC, Kidney (eGFR), Liver (ALT/AST), Thyroid (TSH)',
        '- **Cardiac & Vitals Terms:** Hypertension, Systolic/Diastolic BP, ECG / Sinus Rhythm, SpO2',
        ctx.recentRecords.length > 0
          ? `- **Your Recent Records:** You have ${ctx.recentRecords.length} saved record(s) (latest: *${ctx.recentRecords[0].title}*). Click the paperclip icon below to attach any record for a line-by-line summary.`
          : '- **Tip:** You can also upload lab reports in Medical Records and attach them right here.',
      ];

      return wrap(lines.join('\n'), 'medical_term_prompt', [
        'Explain HbA1c to me',
        'Explain Lipid Panel to me',
        'Explain Kidney Function (Creatinine)',
        'Explain Hypertension to me',
      ]);
    }

    // 5. Doctor Visit Preparation (grounded in actual appointments, meds, vitals, conditions, allergies)
    if (
      q.includes('prepare') ||
      q.includes('doctor visit') ||
      q.includes('appointment') ||
      q.includes('consultation') ||
      q.includes('questions for my doctor') ||
      q.includes('checklist')
    ) {
      const lines: string[] = ['**Personalized Doctor Visit Preparation**', ''];

      if (nextAppt) {
        lines.push(
          `- **Upcoming Visit:** ${formatDateShort(nextAppt.appointmentDate)} at ${nextAppt.slotTime} with **Dr. ${nextAppt.doctor?.fullName || 'Your Clinician'}** (${nextAppt.doctor?.speciality || 'Consultation'}${nextAppt.doctor?.hospital ? `, ${nextAppt.doctor.hospital}` : ''}).`
        );
        if (nextAppt.reason) {
          lines.push(`- **Visit Reason:** ${nextAppt.reason}`);
        }
      } else if (recentAppt) {
        lines.push(
          `- **Most Recent Visit:** ${formatDateShort(recentAppt.appointmentDate)} with Dr. ${recentAppt.doctor?.fullName || 'Clinician'} (${recentAppt.status}). No upcoming visit is currently scheduled.`
        );
      } else {
        lines.push('- **Schedule Status:** No upcoming consultation is currently booked in Appointments.');
      }

      lines.push('');
      lines.push('**Key Questions Tailored to Your Profile**');

      if (activeMedList.length > 0) {
        const medPreview = activeMedList
          .slice(0, 3)
          .map((m) => `${m.name} (${m.dosage})`)
          .join(', ');
        lines.push(
          `- Review my active regimen (${medPreview}): are all doses and food timings still optimal?`
        );
      } else {
        lines.push('- Should I start, stop, or adjust any supplements or routine preventive therapies?');
      }

      if (latestVital?.systolicBp && latestVital?.diastolicBp) {
        lines.push(
          `- How do my recent vitals (BP ${latestVital.systolicBp}/${latestVital.diastolicBp} mmHg${latestVital.heartRate ? `, HR ${latestVital.heartRate} bpm` : ''}) compare with my clinical target?`
        );
      } else {
        lines.push('- Which home vital measurements (BP, blood glucose, weight) should I log before the next check-up?');
      }

      if (ctx.conditions.length > 0) {
        lines.push(
          `- Are any follow-up labs needed for my tracked condition(s): ${ctx.conditions.map((c) => c.name).slice(0, 3).join(', ')}?`
        );
      } else {
        lines.push('- Which preventive screenings or annual blood tests are due for my age group?');
      }

      if (ctx.allergies.length > 0) {
        lines.push(
          `- Confirm my allergy list (${ctx.allergies.map((a) => a.allergen).join(', ')}) before any new prescription.`
        );
      }

      if (ctx.recentRecords.length > 0) {
        lines.push('');
        lines.push(
          `**Records Ready to Share:** *${ctx.recentRecords[0].title}* (${formatDateShort(ctx.recentRecords[0].recordDate)}) and ${Math.max(0, ctx.recentRecords.length - 1)} other recent file(s).`
        );
      }

      return wrap(lines.join('\n'), 'visit_prep', [
        'Check my Health Snapshot',
        'Tell me about my active medicines',
        'What records should I bring?',
      ]);
    }

    // 6. Health Snapshot / Medical Records Summary
    if (
      q.includes('snapshot') ||
      q.includes('my health') ||
      q.includes('summary') ||
      q.includes('overview') ||
      q.includes('vital') ||
      q.includes('records') ||
      q.includes('blood pressure') ||
      q.includes('sugar')
    ) {
      const lines: string[] = [
        `**Personal Health Snapshot (${ctx.patient.fullName})**`,
        '',
      ];

      lines.push(
        `- **Profile:** ${ctx.patient.bloodGroup ? `Blood Group ${ctx.patient.bloodGroup}` : 'Blood group not set'}${ctx.patient.heightCm ? ` | Height ${ctx.patient.heightCm} cm` : ''}${ctx.patient.weightKg ? ` | Weight ${ctx.patient.weightKg} kg` : ''}`
      );

      if (latestVital) {
        const parts: string[] = [];
        if (latestVital.systolicBp && latestVital.diastolicBp) {
          parts.push(`BP ${latestVital.systolicBp}/${latestVital.diastolicBp} mmHg`);
        }
        if (latestVital.heartRate) parts.push(`HR ${latestVital.heartRate} bpm`);
        if (latestVital.bloodSugar) parts.push(`Glucose ${latestVital.bloodSugar} mg/dL`);
        if (latestVital.oxygenSaturation) parts.push(`SpO2 ${latestVital.oxygenSaturation}%`);
        lines.push(
          `- **Latest Vitals (${formatDateShort(latestVital.recordedAt)}):** ${parts.length > 0 ? parts.join(' | ') : 'Recorded without numeric fields'}`
        );
      } else {
        lines.push('- **Latest Vitals:** No vitals recorded yet.');
      }

      lines.push(
        `- **Active Medications & Reminders:** ${activeMedList.length} active medication(s), ${ctx.activeReminders.length} active reminder(s) (${dueReminders.length} due today)`
      );

      if (nextAppt) {
        lines.push(
          `- **Next Appointment:** ${formatDateShort(nextAppt.appointmentDate)} at ${nextAppt.slotTime} with Dr. ${nextAppt.doctor?.fullName || 'Clinician'}`
        );
      } else {
        lines.push('- **Next Appointment:** None scheduled.');
      }

      if (ctx.activePolicies.length > 0) {
        const p = ctx.activePolicies[0];
        lines.push(
          `- **Insurance Coverage:** Active policy *${p.policyName}* (${p.providerName || 'Insurer'})`
        );
      } else {
        lines.push('- **Insurance Coverage:** No active policy linked.');
      }

      if (ctx.allergies.length > 0) {
        lines.push(
          `- **Allergies:** ${ctx.allergies.map((a) => `${a.allergen} (${a.severity})`).join(', ')}`
        );
      }
      if (ctx.conditions.length > 0) {
        lines.push(
          `- **Tracked Conditions:** ${ctx.conditions.map((c) => `${c.name} [${c.status}]`).join(', ')}`
        );
      }
      if (ctx.recentRecords.length > 0) {
        lines.push(
          `- **Recent Medical Records (${ctx.recentRecords.length}):** Latest is *${ctx.recentRecords[0].title}* (${formatDateShort(ctx.recentRecords[0].recordDate)})`
        );
      }

      return wrap(lines.join('\n'), 'snapshot', [
        'Prepare for Doctor Visit',
        'Tell me about my active medicines',
        'Explain a Medical Term',
      ]);
    }

    // 7. Medications, Prescriptions & Adherence Reminders
    if (
      q.includes('medicine') ||
      q.includes('medication') ||
      q.includes('pill') ||
      q.includes('tablet') ||
      q.includes('dose') ||
      q.includes('prescription') ||
      q.includes('drug') ||
      q.includes('reminder')
    ) {
      const lines: string[] = ['**Medications & Adherence Overview**', ''];

      if (activeMedList.length > 0) {
        lines.push(`You currently have **${activeMedList.length} active medication entry(ies)** on file:`);
        lines.push('');
        activeMedList.forEach((m) => {
          lines.push(
            `- **${m.name}** (${m.dosage}) — ${m.frequency}${m.remainingDoses !== null ? ` | ${m.remainingDoses} doses remaining` : ''} (${m.source})`
          );
        });
      } else {
        lines.push(
          'No active medications are currently logged in your Medicines schedule or active prescriptions.'
        );
      }

      if (ctx.activeReminders.length > 0) {
        lines.push('');
        lines.push(`**Active Reminders (${ctx.activeReminders.length} total, ${dueReminders.length} pending today)**`);
        ctx.activeReminders.slice(0, 5).forEach((r) => {
          lines.push(
            `- **${r.title}** at ${r.scheduledTime} (${r.frequency || 'Scheduled'}) — ${r.isCompletedToday ? 'Completed today' : 'Due today'}`
          );
        });
      }

      if (ctx.allergies.length > 0) {
        lines.push('');
        lines.push(
          `**Allergy Safety Note:** Always verify new prescriptions against your recorded allergies: ${ctx.allergies
            .map((a) => `${a.allergen} (${a.severity})`)
            .join(', ')}.`
        );
      }

      return wrap(lines.join('\n'), 'medications', [
        'Prepare for Doctor Visit',
        'Check my Health Snapshot',
        'Explain medication safety tips',
      ]);
    }

    // 8. Insurance & Policies Inquiry
    if (q.includes('insurance') || q.includes('policy') || q.includes('claim') || q.includes('coverage')) {
      const lines: string[] = ['**Insurance & Coverage Summary**', ''];
      if (ctx.activePolicies.length > 0) {
        ctx.activePolicies.forEach((p) => {
          lines.push(
            `- **${p.policyName}** (${p.providerName || 'Insurance Provider'}) — Policy #${p.policyNumber} | Status: ${p.policyStatus}`
          );
          lines.push(
            `  Remaining coverage: INR ${Number(p.remainingCoverage).toLocaleString('en-IN')} of INR ${Number(p.coverageAmount).toLocaleString('en-IN')}`
          );
        });
      } else {
        lines.push('No active insurance policies are currently linked to your profile. You can link or add a policy in the **Insurance** module.');
      }

      return wrap(lines.join('\n'), 'insurance', [
        'Check my Health Snapshot',
        'Prepare for Doctor Visit',
      ]);
    }

    // 9. Explore Health Topics (Sleep, Stress, Nutrition, Heart Health, General)
    if (
      q.includes('explore health topics') ||
      q.includes('health topic') ||
      q.includes('sleep') ||
      q.includes('stress') ||
      q.includes('mental') ||
      q.includes('nutrition') ||
      q.includes('diet') ||
      q.includes('cardiovascular') ||
      q.includes('heart health')
    ) {
      if (q.includes('sleep') || q.includes('insomnia') || q.includes('rest')) {
        return wrap(
          [
            '**Evidence-Based Sleep & Recovery Guidance**',
            '',
            'Consistent, restorative sleep regulates blood pressure, metabolic hormones, and immune recovery.',
            '',
            '- **Anchor Wake & Sleep Times:** Keep sleep and wake hours within a 30-minute window daily, including weekends.',
            '- **Light & Caffeine Cutoffs:** Morning daylight sets circadian rhythm; taper caffeine after early afternoon and dim screens 45 minutes before bed.',
            '- **When to Consult a Clinician:** Seek evaluation if snoring, daytime sleepiness, or insomnia persists beyond 3-4 weeks.',
          ].join('\n'),
          'health_topic',
          ['Tell me about Stress & Mental Wellness', 'Tell me about Cardiovascular Health', 'Check my Health Snapshot']
        );
      }

      if (q.includes('stress') || q.includes('anxiety') || q.includes('mental')) {
        return wrap(
          [
            '**Stress Regulation & Mental Wellness**',
            '',
            'Chronic stress elevates cortisol and resting blood pressure; brief daily resets measurably improve autonomic balance.',
            '',
            '- **Box or Slow Exhale Breathing:** 3-5 minutes of slow nasal breathing (4s inhale, 6s exhale) lowers sympathetic activation.',
            '- **Movement Breaks:** 15-20 minutes of brisk walking improves mood and glucose regulation.',
            '- **Clinical Support:** Discuss persistent low mood, panic, or sleep disruption promptly with a healthcare provider.',
          ].join('\n'),
          'health_topic',
          ['Tell me about Sleep Hygiene & Rest', 'Tell me about Nutrition & Balanced Diet', 'Prepare for Doctor Visit']
        );
      }

      if (q.includes('nutrition') || q.includes('diet') || q.includes('food')) {
        return wrap(
          [
            '**Balanced Clinical Nutrition Principles**',
            '',
            '- **Fiber & Glycemic Balance:** Pair whole vegetables, legumes, and whole grains with lean protein to flatten post-meal glucose spikes.',
            '- **Sodium & Heart Health:** Limiting processed foods and keeping sodium moderate supports healthier systolic blood pressure.',
            ctx.allergies.some((a) => a.category?.toLowerCase().includes('food'))
              ? `- **Your Food Allergies:** Avoid documented allergens (${ctx.allergies.map((a) => a.allergen).join(', ')}).`
              : '- **Personalization:** Visit the **Diet & Nutrient Plans** module for structured daily calorie and macro planning.',
          ].join('\n'),
          'health_topic',
          ['Check my Health Snapshot', 'Tell me about Cardiovascular Health', 'Explain HbA1c to me']
        );
      }

      if (q.includes('cardio') || q.includes('heart')) {
        return wrap(
          [
            '**Cardiovascular Health & Prevention**',
            '',
            latestVital?.systolicBp && latestVital?.diastolicBp
              ? `Your most recent logged blood pressure is **${latestVital.systolicBp}/${latestVital.diastolicBp} mmHg** (${formatDateShort(latestVital.recordedAt)}).`
              : 'Regularly logging resting BP and lipid labs helps track long-term heart health.',
            '',
            '- **Weekly Activity Target:** Aim for 150 minutes of moderate aerobic activity (such as brisk walking or cycling) as cleared by your doctor.',
            '- **Track Key Numbers:** Monitor Blood Pressure, Fasting Lipids (LDL/Triglycerides), and HbA1c periodically.',
            '- **Adherence Matters:** Take prescribed antihypertensive or lipid-lowering medicines consistently unless adjusted by your clinician.',
          ].join('\n'),
          'health_topic',
          ['Explain Hypertension to me', 'Explain Lipid Panel to me', 'Check my Health Snapshot']
        );
      }

      return wrap(
        [
          '**Curated Health Education Topics**',
          '',
          'Choose any topic card in the left sidebar or ask directly about:',
          '',
          '- **Sleep Hygiene & Rest:** Circadian timing, restorative sleep habits, and insomnia red flags',
          '- **Stress & Mental Wellness:** Autonomic calming techniques and resilience strategies',
          '- **Nutrition & Balanced Diet:** Blood-sugar steady meals, protein/fiber balance, and hydration',
          '- **Cardiovascular Health:** Blood pressure, lipid profile targets, and safe activity planning',
        ].join('\n'),
        'health_topic_menu',
        [
          'Tell me more about Sleep Hygiene & Rest',
          'Tell me more about Cardiovascular Health',
          'Tell me more about Nutrition & Balanced Diet',
        ]
      );
    }

    // 10. Common non-emergency symptom guidance
    if (
      q.includes('headache') ||
      q.includes('fever') ||
      q.includes('cough') ||
      q.includes('cold') ||
      q.includes('stomach') ||
      q.includes('pain') ||
      q.includes('dizzy') ||
      q.includes('tired') ||
      q.includes('fatigue') ||
      q.includes('symptom')
    ) {
      return wrap(
        [
          '**Structured Symptom Assessment Guide**',
          '',
          `Because safe assessment depends on duration and vital signs, consider these clinical checkpoints while observing your symptoms:`,
          '',
          '- **Track Onset & Severity:** Note when the symptom began, whether it is constant or intermittent, and what makes it better or worse.',
          '- **Check Baseline Vitals:** If you have a thermometer, pulse oximeter, or BP cuff, log a fresh reading in **Vitals** so your doctor can compare trends.',
          '- **When to Seek Prompt Care:** High persistent fever (> 102 F / 38.9 C), worsening pain, confusion, persistent vomiting, or inability to keep fluids down warrant urgent clinical review.',
        ].join('\n'),
        'symptom_guidance',
        [
          'Prepare for Doctor Visit',
          'Check my Health Snapshot',
          'Tell me about my active medicines',
        ]
      );
    }

    // 11. Intelligent context-aware general response (never repeats identical boilerplate)
    const contextSummaryParts: string[] = [];
    if (latestVital?.systolicBp && latestVital?.diastolicBp) {
      contextSummaryParts.push(`Latest BP ${latestVital.systolicBp}/${latestVital.diastolicBp} mmHg`);
    }
    if (activeMedList.length > 0) {
      contextSummaryParts.push(`${activeMedList.length} active medication(s)`);
    }
    if (ctx.recentRecords.length > 0) {
      contextSummaryParts.push(`${ctx.recentRecords.length} medical record(s)`);
    }

    return wrap(
      [
        '**Clinical AI Companion Guidance**',
        '',
        `I reviewed your question regarding *"${rawMessage.slice(0, 120)}${rawMessage.length > 120 ? '...' : ''}"* alongside your patient profile${contextSummaryParts.length > 0 ? ` (${contextSummaryParts.join(', ')})` : ''}.`,
        '',
        'To give you the most accurate, personalized guidance, let me know which focus you want next:',
        '',
        '- **Lab & Medical Terms:** Paste any report term or value (e.g., *HbA1c*, *Creatinine*, *LDL*, *TSH*) to see what it measures.',
        '- **Analyze a Saved Record:** Use the paperclip icon in the message bar to attach any uploaded record or prescription for a structured review.',
        '- **Medication & Visit Planning:** Ask about your current medicines, reminders, or a tailored checklist for your next doctor visit.',
      ].join('\n'),
      'general_guidance',
      [
        'Check my Health Snapshot',
        'Explain HbA1c to me',
        'Prepare for Doctor Visit',
        'Tell me about my active medicines',
      ]
    );
  }
}
