import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
} from '@google/genai';
import {
  INCIDENT_TYPES,
  type ComplaintCategory,
  type ComplaintPriority,
  type ComplaintRecord,
  type Incident,
} from '../types/pfr.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface EmergencyReportAnalysis {
  detected_language: 'en' | 'ur' | 'mixed';
  suggested_incident_type: string;
  suggested_severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  extracted_location: string;
  extracted_city: string;
  summary_en: string;
  summary_ur: string;
  missing_details: string[];
  possible_duplicate_incident_id: string | null;
  duplicate_reason: string | null;
  priority_rationale: string;
  advisory_disclaimer: string;
}

export async function analyzeEmergencyReport(
  reportText: string,
  activeIncidents: Pick<Incident, 'incident_id' | 'city' | 'address' | 'incident_type' | 'description' | 'created_at'>[]
): Promise<EmergencyReportAnalysis> {
  const ai = getAiClient();

  const activeContext = activeIncidents.slice(0, 15).map((inc) => ({
    incident_id: inc.incident_id,
    city: inc.city,
    address: inc.address,
    incident_type: inc.incident_type,
    description: inc.description,
    created_at: inc.created_at,
  }));

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Analyze this emergency fire report from Pakistan (may be in English, Urdu, or Roman Urdu).
Report text: """${reportText}"""

Active recent incidents for duplicate check:
${JSON.stringify(activeContext)}

Allowed incident types: ${INCIDENT_TYPES.join(', ')}.
Return structured JSON. Never claim dispatch has already happened; you are strictly an advisory triage assistant for human operators.`,
    config: {
      systemInstruction:
        'You are the optional AI Emergency Triage Assistant for Pakistan Fire Rescue. Extract location details in Pakistan, classify incident type and severity conservatively, identify missing life-safety details (floor, trapped occupants, gas/chemical hazard, landmark), detect possible duplicate active incidents, and provide concise summaries in both English and Urdu. Always emphasize human dispatchers make final decisions.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detected_language: { type: Type.STRING },
          suggested_incident_type: { type: Type.STRING },
          suggested_severity: { type: Type.STRING },
          extracted_location: { type: Type.STRING },
          extracted_city: { type: Type.STRING },
          summary_en: { type: Type.STRING },
          summary_ur: { type: Type.STRING },
          missing_details: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          possible_duplicate_incident_id: { type: Type.STRING, nullable: true },
          duplicate_reason: { type: Type.STRING, nullable: true },
          priority_rationale: { type: Type.STRING },
        },
        required: [
          'detected_language',
          'suggested_incident_type',
          'suggested_severity',
          'extracted_location',
          'extracted_city',
          'summary_en',
          'summary_ur',
          'missing_details',
          'priority_rationale',
        ],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as Omit<EmergencyReportAnalysis, 'advisory_disclaimer'>;

  const normalizedType = INCIDENT_TYPES.includes(parsed.suggested_incident_type as (typeof INCIDENT_TYPES)[number])
    ? parsed.suggested_incident_type
    : 'Other emergency';

  const normalizedSeverity: EmergencyReportAnalysis['suggested_severity'] =
    parsed.suggested_severity === 'LOW' ||
    parsed.suggested_severity === 'MEDIUM' ||
    parsed.suggested_severity === 'HIGH' ||
    parsed.suggested_severity === 'CRITICAL'
      ? parsed.suggested_severity
      : 'HIGH';

  const lang: EmergencyReportAnalysis['detected_language'] =
    parsed.detected_language === 'ur' || parsed.detected_language === 'mixed' ? parsed.detected_language : 'en';

  return {
    ...parsed,
    detected_language: lang,
    suggested_incident_type: normalizedType,
    suggested_severity: normalizedSeverity,
    possible_duplicate_incident_id: parsed.possible_duplicate_incident_id || null,
    duplicate_reason: parsed.duplicate_reason || null,
    advisory_disclaimer:
      'AI triage is advisory only. Human dispatchers verify all details and authorize fire station dispatch.',
  };
}

export interface ComplaintAgentToolHandlers {
  lookupIncident: (incidentId: string) => Record<string, unknown> | null;
  lookupComplaint: (complaintId: string) => ComplaintRecord | null;
  listStationsByCity: (city?: string) => Array<Record<string, unknown>>;
  fileComplaint: (args: {
    incident_id?: string | null;
    complainant_name?: string | null;
    complainant_phone?: string | null;
    is_anonymous?: boolean;
    city: string;
    province: string;
    category: ComplaintCategory;
    priority: ComplaintPriority;
    subject: string;
    description: string;
    ai_triage_summary: string;
  }) => ComplaintRecord;
  escalateComplaint: (complaintId: string, reason: string) => ComplaintRecord | null;
}

export interface ComplaintAgentTurnResult {
  reply: string;
  actions_taken: Array<{ tool: string; summary: string }>;
  complaint_id: string | null;
  incident_id: string | null;
}

const lookupIncidentTool: FunctionDeclaration = {
  name: 'lookup_incident',
  description:
    'Look up an existing fire incident by its reference ID (e.g. PFR-2026-000001) to check its current truthful status, assigned fire station, engine dispatch status, and active rescue drone telemetry.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      incident_id: {
        type: Type.STRING,
        description: 'The PFR incident reference ID such as PFR-2026-000001.',
      },
    },
    required: ['incident_id'],
  },
};

const lookupComplaintTool: FunctionDeclaration = {
  name: 'lookup_complaint',
  description: 'Look up an existing citizen complaint record by complaint ID (e.g. CMP-2026-000001).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      complaint_id: {
        type: Type.STRING,
        description: 'The complaint reference ID such as CMP-2026-000001.',
      },
    },
    required: ['complaint_id'],
  },
};

const listStationsTool: FunctionDeclaration = {
  name: 'list_nearby_stations',
  description:
    'List registered sandbox fire stations in Pakistan optionally filtered by city (e.g. Karachi, Lahore, Islamabad, Peshawar, Quetta, Multan).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      city: {
        type: Type.STRING,
        description: 'City name in Pakistan, optional.',
      },
    },
  },
};

const fileComplaintTool: FunctionDeclaration = {
  name: 'file_complaint',
  description:
    'Create and persist a formal complaint record in Pakistan Fire Rescue once the complainant provides a clear issue, city/location, and details.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      incident_id: {
        type: Type.STRING,
        description: 'Related incident ID (PFR-...) if applicable.',
        nullable: true,
      },
      complainant_name: {
        type: Type.STRING,
        description: 'Name of complainant if provided and not anonymous.',
        nullable: true,
      },
      complainant_phone: {
        type: Type.STRING,
        description: 'Phone number of complainant if provided and not anonymous.',
        nullable: true,
      },
      is_anonymous: {
        type: Type.BOOLEAN,
        description: 'Set true if the complainant wants to stay anonymous or did not share contact details.',
      },
      city: {
        type: Type.STRING,
        description: 'City in Pakistan (e.g. Karachi, Lahore, Islamabad, Peshawar, Quetta).',
      },
      province: {
        type: Type.STRING,
        description: 'Province or territory (e.g. Sindh, Punjab, Khyber Pakhtunkhwa, Balochistan, Islamabad Capital Territory).',
      },
      category: {
        type: Type.STRING,
        description:
          'One of: RESPONSE_DELAY, FIRE_HAZARD_VIOLATION, DISPATCH_CONDUCT, EQUIPMENT_OR_HYDRANT, FALSE_STATUS_DISPUTE, GENERAL_GRIEVANCE',
      },
      priority: {
        type: Type.STRING,
        description: 'One of: LOW, MEDIUM, HIGH, URGENT',
      },
      subject: {
        type: Type.STRING,
        description: 'Concise 1-line title summarizing the complaint.',
      },
      description: {
        type: Type.STRING,
        description: 'Detailed description of the complainant issue.',
      },
      ai_triage_summary: {
        type: Type.STRING,
        description: 'Concise dispatcher-ready summary and recommended action.',
      },
    },
    required: ['city', 'province', 'category', 'priority', 'subject', 'description', 'ai_triage_summary'],
  },
};

const escalateComplaintTool: FunctionDeclaration = {
  name: 'escalate_complaint',
  description:
    'Escalate an existing complaint ID (CMP-...) to supervisor/central review when there is an urgent delay, safety risk, or unresolved grievance.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      complaint_id: {
        type: Type.STRING,
        description: 'Complaint reference ID such as CMP-2026-000001.',
      },
      reason: {
        type: Type.STRING,
        description: 'Clear reason for escalation.',
      },
    },
    required: ['complaint_id', 'reason'],
  },
};

export async function runComplainantAgentTurn(
  messages: Array<{ role: 'user' | 'assistant'; text: string }>,
  options: {
    preferredLang: 'en' | 'ur';
    contextIncidentId?: string;
    contextCity?: string;
    handlers: ComplaintAgentToolHandlers;
  }
): Promise<ComplaintAgentTurnResult> {
  const ai = getAiClient();

  const tools = [
    {
      functionDeclarations: [
        lookupIncidentTool,
        lookupComplaintTool,
        listStationsTool,
        fileComplaintTool,
        escalateComplaintTool,
      ],
    },
  ];

  const contents: Content[] = messages.slice(-12).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.text }],
  }));

  const contextHint = [
    options.contextIncidentId ? `Currently viewed incident ID: ${options.contextIncidentId}` : '',
    options.contextCity ? `Citizen selected city: ${options.contextCity}` : '',
    `UI language preference: ${options.preferredLang === 'ur' ? 'Urdu' : 'English'} (always reply in the language the complainant used).`,
  ]
    .filter(Boolean)
    .join('\n');

  const systemInstruction = `You are the AI Complainant Support & Grievance Resolution Agent for Pakistan Fire Rescue.
Your mission is to empathetically help citizens and complainants in English, Urdu, or Roman Urdu with:
1. Checking the real status of a fire emergency report (lookup_incident) and explaining honestly whether a human dispatcher has acknowledged or dispatched a vehicle yet.
2. Filing formal complaints (file_complaint) regarding delayed response, blocked fire exits / building fire hazards, faulty hydrants/equipment, dispatch conduct, or status disputes.
3. Checking or escalating existing complaints (lookup_complaint, escalate_complaint).
4. Identifying nearby registered sandbox stations (list_nearby_stations).

CRITICAL SAFETY & TRUTHFULNESS RULES:
- If the complainant is reporting an ACTIVE, ONGOING FIRE or people currently trapped, immediately tell them to dial Rescue 1122 or Fire Brigade 16 by phone right now AND press the red "CALL FIRE RESCUE – SOS" button, before handling any complaint paperwork.
- NEVER claim an official Rescue 1122 unit was dispatched unless lookup_incident confirms FIRE ENGINE DISPATCHED, TEAM ON THE WAY, or later. Note clearly when records are demo/sandbox entries.
- Ask at most 1-2 short clarifying questions if city or core issue details are missing before calling file_complaint. Once you have the issue, city, and province, call file_complaint immediately and share the generated CMP-... reference ID.
- Keep responses concise, structured, respectful, and actionable.

Context:
${contextHint}`;

  const actionsTaken: Array<{ tool: string; summary: string }> = [];
  let createdOrReferencedComplaintId: string | null = null;
  let referencedIncidentId: string | null = options.contextIncidentId || null;

  for (let round = 0; round < 4; round++) {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        tools,
      },
    });

    const candidateContent = response.candidates?.[0]?.content;
    const functionCalls = response.functionCalls;

    if (!functionCalls || functionCalls.length === 0) {
      return {
        reply: (response.text || '').trim() || 'I am here to assist with your complaint. Could you share the city and details?',
        actions_taken: actionsTaken,
        complaint_id: createdOrReferencedComplaintId,
        incident_id: referencedIncidentId,
      };
    }

    if (candidateContent) {
      contents.push(candidateContent);
    }

    const functionResponseParts = [];
    for (const call of functionCalls) {
      const args = (call.args || {}) as Record<string, unknown>;
      let toolResult: Record<string, unknown>;

      if (call.name === 'lookup_incident') {
        const incId = String(args.incident_id || '').trim().toUpperCase();
        const inc = options.handlers.lookupIncident(incId);
        if (inc) {
          referencedIncidentId = incId;
          actionsTaken.push({ tool: 'lookup_incident', summary: `Checked incident ${incId}` });
          toolResult = { found: true, incident: inc };
        } else {
          actionsTaken.push({ tool: 'lookup_incident', summary: `Incident ${incId} not found` });
          toolResult = { found: false, error: `No incident found with ID ${incId}` };
        }
      } else if (call.name === 'lookup_complaint') {
        const cmpId = String(args.complaint_id || '').trim().toUpperCase();
        const cmp = options.handlers.lookupComplaint(cmpId);
        if (cmp) {
          createdOrReferencedComplaintId = cmp.complaint_id;
          actionsTaken.push({ tool: 'lookup_complaint', summary: `Checked complaint ${cmp.complaint_id} (${cmp.status})` });
          toolResult = { found: true, complaint: cmp };
        } else {
          actionsTaken.push({ tool: 'lookup_complaint', summary: `Complaint ${cmpId} not found` });
          toolResult = { found: false, error: `No complaint found with ID ${cmpId}` };
        }
      } else if (call.name === 'list_nearby_stations') {
        const cityArg = args.city ? String(args.city) : undefined;
        const list = options.handlers.listStationsByCity(cityArg);
        actionsTaken.push({ tool: 'list_nearby_stations', summary: `Found ${list.length} station(s)${cityArg ? ` in ${cityArg}` : ''}` });
        toolResult = { stations: list };
      } else if (call.name === 'file_complaint') {
        const filed = options.handlers.fileComplaint({
          incident_id: args.incident_id ? String(args.incident_id).trim().toUpperCase() : null,
          complainant_name: args.complainant_name ? String(args.complainant_name) : null,
          complainant_phone: args.complainant_phone ? String(args.complainant_phone) : null,
          is_anonymous: Boolean(args.is_anonymous),
          city: String(args.city || options.contextCity || 'Islamabad'),
          province: String(args.province || 'Islamabad Capital Territory'),
          category: String(args.category || 'GENERAL_GRIEVANCE') as ComplaintCategory,
          priority: String(args.priority || 'MEDIUM') as ComplaintPriority,
          subject: String(args.subject || 'Citizen Fire Rescue Complaint'),
          description: String(args.description || ''),
          ai_triage_summary: String(args.ai_triage_summary || ''),
        });
        createdOrReferencedComplaintId = filed.complaint_id;
        if (filed.incident_id) referencedIncidentId = filed.incident_id;
        actionsTaken.push({ tool: 'file_complaint', summary: `Filed ${filed.complaint_id} (${filed.priority})` });
        toolResult = { filed: true, complaint: filed };
      } else if (call.name === 'escalate_complaint') {
        const cmpId = String(args.complaint_id || '').trim().toUpperCase();
        const reason = String(args.reason || 'Escalated at complainant request');
        const updated = options.handlers.escalateComplaint(cmpId, reason);
        if (updated) {
          createdOrReferencedComplaintId = updated.complaint_id;
          actionsTaken.push({ tool: 'escalate_complaint', summary: `Escalated ${updated.complaint_id}` });
          toolResult = { escalated: true, complaint: updated };
        } else {
          toolResult = { escalated: false, error: `Complaint ${cmpId} not found.` };
        }
      } else {
        toolResult = { error: `Unknown tool: ${call.name}` };
      }

      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: toolResult,
        },
      });
    }

    contents.push({
      role: 'user',
      parts: functionResponseParts,
    });
  }

  return {
    reply: 'Your request has been processed. Please verify the reference ID above or contact Rescue 1122 in an active emergency.',
    actions_taken: actionsTaken,
    complaint_id: createdOrReferencedComplaintId,
    incident_id: referencedIncidentId,
  };
}
