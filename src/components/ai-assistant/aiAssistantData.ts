export interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  content: string;
  timestamp: string;
  isHelpful?: boolean | null;
  savedToNotes?: boolean;
  suggestedQuestions?: string[];
  isEmergencyAlert?: boolean;
  attachedRecord?: {
    id: string;
    title: string;
    type: string;
    recordDate?: string;
  } | null;
}

export interface ChatConversation {
  id: string;
  title: string;
  date: string;
  messages: ChatMessage[];
}

export interface SavedHealthNote {
  id: string;
  title: string;
  content: string;
  date: string;
}

export interface HealthTopicItem {
  id: string;
  title: string;
  category: string;
  iconName: string;
  summary: string;
  whyItMatters: string;
  healthyHabits: string[];
  doctorQuestions: string[];
}

export interface AIAssistantSettingsState {
  responseStyle: 'Simple' | 'Detailed' | 'Professional';
  language: 'English' | 'Tamil' | 'Hindi';
  saveHistory: boolean;
}

export interface HealthTipItem {
  id: string;
  tip: string;
  category: string;
}

export const EMERGENCY_KEYWORDS = [
  'chest pain',
  'severe breathing',
  'difficulty breathing',
  'unconscious',
  'heavy bleeding',
  'severe injury',
  'heart attack',
  'stroke',
  'seizure'
];

export const HEALTH_TOPICS_DATABASE: HealthTopicItem[] = [
  {
    id: 'TOPIC-01',
    title: 'Sleep Hygiene & Rest',
    category: 'Sleep',
    iconName: 'Moon',
    summary: 'Consistent 7-9 hours of restful sleep supports immunity, cognitive clarity, and cardiovascular health.',
    whyItMatters: 'Chronic sleep deprivation increases risk of hypertension, weight gain, and impaired memory consolidation.',
    healthyHabits: [
      'Maintain a consistent sleep schedule (bedtime & wake time).',
      'Keep bedroom dark, quiet, and cool (18-21°C).',
      'Avoid blue light screens 60 minutes before bedtime.'
    ],
    doctorQuestions: [
      'Could my daily fatigue be linked to sleep apnea?',
      'Is my current medication affecting my sleep cycle?'
    ]
  },
  {
    id: 'TOPIC-02',
    title: 'Stress & Mental Wellness',
    category: 'Mental Health',
    iconName: 'Heart',
    summary: 'Managing stress through mindfulness and routine protects mental clarity and lowers cortisol levels.',
    whyItMatters: 'Unmanaged chronic stress elevates heart rate, blood pressure, and disrupts digestive balance.',
    healthyHabits: [
      'Practice 5 minutes of deep box breathing twice daily.',
      'Take regular micro-breaks during work sessions.',
      'Engage in outdoor walks in natural sunlight.'
    ],
    doctorQuestions: [
      'Are my physical symptoms (headaches/palpitations) stress-related?',
      'Can you recommend stress management resources or specialists?'
    ]
  },
  {
    id: 'TOPIC-03',
    title: 'Nutrition & Balanced Diet',
    category: 'Diet',
    iconName: 'Utensils',
    summary: 'A whole-food diet rich in fiber, lean proteins, and healthy fats fuels daily energy and digestive wellness.',
    whyItMatters: 'Balanced nutrition helps stabilize blood sugar, manage blood pressure, and support gut microbiota.',
    healthyHabits: [
      'Fill half your plate with colorful vegetables at lunch and dinner.',
      'Stay hydrated with 2-3 liters of water daily.',
      'Limit processed sugars and refined sodium intake.'
    ],
    doctorQuestions: [
      'Does my blood work suggest any vitamin or mineral deficiencies?',
      'Should I modify my dietary intake for my blood pressure?'
    ]
  },
  {
    id: 'TOPIC-04',
    title: 'Cardiovascular Health',
    category: 'Heart Health',
    iconName: 'Activity',
    summary: 'Regular aerobic exercise, low sodium, and blood pressure monitoring maintain strong vascular health.',
    whyItMatters: 'Heart health is key to longevity and preventing heart attacks, strokes, and arterial stiffness.',
    healthyHabits: [
      'Aim for 150 minutes of moderate aerobic exercise per week.',
      'Monitor blood pressure at home regularly.',
      'Avoid tobacco products and limit excessive alcohol.'
    ],
    doctorQuestions: [
      'What is my target blood pressure range?',
      'How often should I test my lipid panel / cholesterol levels?'
    ]
  }
];

export const HEALTH_TIPS_COLLECTION: HealthTipItem[] = [
  { id: 'TIP-1', tip: 'Staying hydrated with 8 glasses of water daily helps maintain energy levels and kidney function.', category: 'Hydration' },
  { id: 'TIP-2', tip: 'Taking 5-minute movement breaks every hour improves circulation and reduces postural strain.', category: 'Exercise' },
  { id: 'TIP-3', tip: 'Limiting screen exposure 60 minutes before bed enhances natural melatonin production for deeper sleep.', category: 'Sleep' },
  { id: 'TIP-4', tip: 'Eating high-fiber foods like oats, apples, and lentils supports stable blood sugar levels.', category: 'Nutrition' }
];

export const DEFAULT_AI_SETTINGS: AIAssistantSettingsState = {
  responseStyle: 'Simple',
  language: 'English',
  saveHistory: true
};

// MULTI-STYLE & MULTI-LINGUAL CLIENT FALLBACK ENGINE
export const generateDemoAIResponse = (
  userQuery: string,
  style: 'Simple' | 'Detailed' | 'Professional' = 'Simple',
  language: 'English' | 'Tamil' | 'Hindi' = 'English'
): { content: string; questions: string[]; isEmergency: boolean } => {
  const queryLower = userQuery.toLowerCase().trim();

  // 1. Check Emergency First
  const isEmergency = EMERGENCY_KEYWORDS.some((kw) => queryLower.includes(kw));
  if (isEmergency) {
    let content =
      '**Urgent Emergency Guidance**\n\nYour message contains symptoms that may require immediate medical care (such as chest pain or difficulty breathing). Please open **SOS & Emergency** or contact **108 Ambulance** immediately.';
    if (language === 'Tamil') {
      content =
        '**அவசர நிலை எச்சரிக்கை**: உங்கள் செய்தியில் தீவிர மருத்துவ அறிகுறிகள் (நெஞ்சு வலி அல்லது மூச்சுத்திணறல்) கண்டறியப்பட்டுள்ளன. உடனடியாக 108 ஆம்புலன்ஸ் அல்லது SOS அவசர சேவையை தொடர்பு கொள்ளவும்.';
    } else if (language === 'Hindi') {
      content =
        '**आपातकालीन चेतावनी**: आपके संदेश में गंभीर चिकित्सा लक्षण (जैसे सीने में दर्द या सांस लेने में तकलीफ) पाए गए हैं। कृपया तुरंत 108 एम्बुलेंस या SOS आपातकालीन सेवा से संपर्क करें।';
    }
    return {
      content,
      questions:
        language === 'Tamil'
          ? ['SOS அவசரம்', '108 ஆம்புலன்ஸ்', 'அருகிலுள்ள மருத்துவமனை']
          : language === 'Hindi'
          ? ['SOS आपातकाल', '108 एम्बुलेंस', 'पास के अस्पताल']
          : ['Open SOS & Emergency', 'Find Nearby Emergency Hospitals'],
      isEmergency: true,
    };
  }

  // 2. Greetings
  if (/^(hi|hello|hey|good morning|good afternoon|good evening|namaste|vanakkam|help)[!.\s]*$/i.test(queryLower)) {
    let content =
      '**Hello — How Can I Help Today?**\n\n- **Medical Terms & Lab Values:** Ask what any report term such as *HbA1c*, *Creatinine*, *LDL*, or *ECG* means.\n- **Doctor Visit Prep:** Build a structured question checklist before your consultation.\n- **Medicines & Records:** Attach a medical record below or review your active schedule.';
    if (language === 'Tamil') {
      content =
        '**வணக்கம் — இன்று எவ்வாறு உதவலாம்?**\n\nமருத்துவ வார்த்தைகள், மருந்து அட்டவணை, பரிசோதனை முடிவுகள் மற்றும் மருத்துவர் சந்திப்பு தயாரிப்புகளில் நான் வழிகாட்ட தயாராக உள்ளேன்.';
    } else if (language === 'Hindi') {
      content =
        '**नमस्ते — आज मैं आपकी किस प्रकार सहायता कर सकता हूँ?**\n\nआप मुझसे मेडिकल शब्दों का अर्थ, जांच रिपोर्ट, दवाइयों की समय-सारिणी और डॉक्टर विज़िट की तैयारी के बारे में पूछ सकते हैं।';
    }
    return {
      content,
      questions: ['Check my Health Snapshot', 'Prepare for Doctor Visit', 'Explain HbA1c to me', 'Tell me about my active medicines'],
      isEmergency: false,
    };
  }

  // 3. Medication Reminder / Medicines prompt
  if (
    queryLower.includes('medicine') ||
    queryLower.includes('medication') ||
    queryLower.includes('set reminder') ||
    queryLower.includes('pill') ||
    queryLower.includes('நினைவூட்டல்')
  ) {
    let content = '';
    if (style === 'Simple') {
      content =
        '**Medications & Reminder Setup**\n\n- Check the **Medicines** or **Reminders** section to view scheduled doses, mark doses taken, and configure time alerts.\n- Always follow food instructions (*Before Food* / *After Food*) listed on your prescription.';
    } else if (style === 'Detailed') {
      content =
        '**Medication Schedule & Adherence Guide**\n\n1. **Configure Dose Times:** Open **Medicines** or **Reminders** to manage exact morning, afternoon, or evening schedules.\n2. **Missed Dose Safety:** Take a missed dose as soon as remembered unless it is nearly time for your next scheduled dose. Never take two doses together unless directed by a clinician.\n3. **Prescription Sync:** Active confirmed prescriptions appear automatically in your patient medication tracker.';
    } else {
      content =
        '**Clinical Medication Adherence Protocol**\n\n- **Regimen Verification:** Cross-check active therapies and due reminders in the patient medication module.\n- **Administration Safety:** Maintain consistent dosing intervals and avoid double-dosing after late recognition.\n- **Clinician Oversight:** Consult your prescribing physician before modifying or discontinuing maintenance drugs.';
    }

    if (language === 'Tamil') {
      content =
        '**மருந்து நினைவூட்டல் அமைப்பு**: உங்கள் மருந்துகளுக்கான தினசரி நினைவூட்டலை அமைக்க **Medicines** அல்லது **Reminders** பகுதிக்கு செல்லவும்.';
    } else if (language === 'Hindi') {
      content =
        '**दवा रिमाइंडर्स सेटिंग**: अपनी दवाइयों के लिए दैनिक रिमाइंडर सेट करने हेतु **Medicines** या **Reminders** अनुभाग में जाएं।';
    }

    return {
      content,
      questions: ['Check my Health Snapshot', 'Prepare for Doctor Visit', 'What to do if I miss a dose?'],
      isEmergency: false,
    };
  }

  // 4. Explain Medical Term prompt / Term questions
  if (queryLower.includes('explain') || queryLower.includes('medical term') || queryLower.includes('hba1c') || queryLower.includes('hypertension') || queryLower.includes('ecg') || queryLower.includes('lipid')) {
    const content =
      '**Medical Term & Report Explainer**\n\nShare any term from your report (such as **HbA1c**, **Lipid Panel**, **Creatinine / eGFR**, **TSH**, **CBC**, **ECG**, or **Hypertension**) or use the Medical Term Dictionary to view reference ranges and plain-language summaries.';
    return {
      content,
      questions: ['Explain HbA1c to me', 'Explain Hypertension to me', 'Check my Health Snapshot'],
      isEmergency: false,
    };
  }

  // 5. Doctor visit prep
  if (queryLower.includes('prepare') || queryLower.includes('doctor visit') || queryLower.includes('appointment')) {
    const content =
      '**Doctor Visit Preparation Checklist**\n\n- Review your current symptoms, onset dates, and home vitals log.\n- Bring your active medication list, allergies, and recent lab reports.\n- Ask: *Which follow-up tests do I need, and are any current doses due for adjustment?*';
    return {
      content,
      questions: ['Check my Health Snapshot', 'Tell me about my active medicines'],
      isEmergency: false,
    };
  }

  // 6. Headache / Migraine Queries
  if (queryLower.includes('headache') || queryLower.includes('migraine')) {
    let content = '';
    if (style === 'Simple') {
      content =
        '**Headache Relief & Triage**\n\n- Rest in a quiet, dimly lit room.\n- Drink 1-2 glasses of water and apply a cool compress.\n- Seek urgent medical care if severe, sudden-onset ("thunderclap"), or accompanied by fever, stiff neck, or vision changes.';
    } else if (style === 'Detailed') {
      content =
        '**Comprehensive Headache Guide**\n\n- **Common Triggers:** Dehydration, neck/shoulder tension, sleep disruption, caffeine changes, or prolonged screen exposure.\n- **Home Care Steps:** Hydrate steadily, reduce bright light/screen glare, and record blood pressure if headaches recur.\n- **Red Flags:** Sudden intense pain, neurological weakness, slurred speech, fever, or persistent vomiting requires prompt ER evaluation.';
    } else {
      content =
        '**Clinical Cephalalgia Evaluation Notes**\n\n- **Differential Considerations:** Tension-type cephalalgia, migraine without/with aura, or secondary blood pressure elevation.\n- **Escalation Criteria:** Acute thunderclap onset or focal neurological findings require urgent neuroimaging evaluation.';
    }

    if (language === 'Tamil') {
      content =
        'தலைவலி பொதுவாக நீர்ச்சத்து குறைபாடு, மனஅழுத்தம், தூக்கமின்மை அல்லது கண்கள் சோர்வடைவதால் ஏற்படலாம். அமைதியான அறையில் ஓய்வெடுத்து தண்ணீர் குடிக்கவும். தீவிரமாக இருந்தால் மருத்துவரை அணுகவும்.';
    } else if (language === 'Hindi') {
      content =
        'सिरदर्द आमतौर पर डिहाइड्रेशन, तनाव, नींद की कमी या आंखों के तनाव से हो सकता है। शांत कमरे में आराम करें और पर्याप्त पानी पिएं। गंभीर लक्षण होने पर डॉक्टर से सलाह लें।';
    }

    return {
      content,
      questions: ['Prepare for Doctor Visit', 'Check my Health Snapshot', 'Tell me about my active medicines'],
      isEmergency: false,
    };
  }

  // 7. Fever / Cold Queries
  if (queryLower.includes('fever') || queryLower.includes('temperature') || queryLower.includes('cold')) {
    let content =
      '**Fever & Recovery Guidance**\n\n- Rest and maintain fluid intake with water, oral rehydration solution, or warm broths.\n- Log periodic temperature readings in **Vitals**.\n- Seek medical attention if fever exceeds **102 F (38.9 C)**, lasts beyond 3 days, or occurs with breathing distress or confusion.';
    if (language === 'Tamil') {
      content =
        'காய்ச்சல் உடலின் நோய் எதிர்ப்பு அமைப்பு தொற்றுடன் போராடுவதன் அறிகுறியாகும். போதுமான தண்ணீர் குடித்து ஓய்வு எடுக்கவும். 102°F க்கும் அதிகமாக இருந்தால் மருத்துவரை அணுகவும்.';
    } else if (language === 'Hindi') {
      content =
        'बुखार शरीर की प्रतिरक्षा प्रतिक्रिया का संकेत है। भरपूर आराम करें, तरल पदार्थ लें और तापमान मॉनिटर करें। 102°F से अधिक होने पर डॉक्टर से सलाह लें।';
    }
    return {
      content,
      questions: ['Prepare for Doctor Visit', 'Check my Health Snapshot'],
      isEmergency: false,
    };
  }

  // 8. Diet / Nutrition / Health Topics
  if (queryLower.includes('diet') || queryLower.includes('food') || queryLower.includes('nutrition') || queryLower.includes('topic') || queryLower.includes('sleep') || queryLower.includes('stress') || queryLower.includes('cardio')) {
    let content =
      '**Evidence-Based Health & Lifestyle Guidance**\n\n- **Balanced Plate:** Pair high-fiber vegetables and whole grains with lean protein while moderating excess sodium.\n- **Sleep & Stress:** Keep consistent sleep/wake hours and take brief daytime breathing/movement breaks.\n- **Preventive Tracking:** Review BP, glucose, and lipid targets periodically in Health Analytics.';
    if (language === 'Tamil') {
      content =
        'சீரான ஆரோக்கியத்திற்கு காய்கறிகள், புரதம் மற்றும் முழு தானியங்களை சேர்த்து, தினமும் போதுமான தண்ணீரும் சீரான தூக்கமும் கடைப்பிடிக்கவும்.';
    } else if (language === 'Hindi') {
      content =
        'बेहतर स्वास्थ्य के लिए संतुलित आहार, पर्याप्त जल सेवन, नियमित हल्का व्यायाम और 7-8 घंटे की नियमित नींद अपनाएं।';
    }
    return {
      content,
      questions: ['Tell me more about Sleep Hygiene & Rest', 'Tell me more about Cardiovascular Health', 'Check my Health Snapshot'],
      isEmergency: false,
    };
  }

  // 9. General Fallback (concise & actionable)
  let content =
    '**AI Health Companion Guidance**\n\nAsk me about your latest vitals, active medications, any medical term or lab test, or attach a saved record below for a structured review.';
  if (language === 'Tamil') {
    content =
      'வணக்கம்! உங்களின் மருத்துவ சந்தேகங்கள், மருந்துகள், பரிசோதனை முடிவுகள் மற்றும் மருத்துவ சந்திப்புகளுக்கு வழிகாட்ட தயாராக உள்ளேன்.';
  } else if (language === 'Hindi') {
    content =
      'नमस्ते! मैं आपकी स्वास्थ्य जानकारी, दवाइयों, जांच रिपोर्ट और डॉक्टर अपॉइंटमेंट की तैयारी में मार्गदर्शन करने के लिए उपलब्ध हूँ।';
  }

  return {
    content,
    questions: ['Check my Health Snapshot', 'Explain a Medical Term', 'Prepare for Doctor Visit', 'Tell me about my active medicines'],
    isEmergency: false,
  };
};
