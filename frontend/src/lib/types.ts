export interface User { id: string; name: string; email: string; }
export interface Profile {
  user_id: string; college: string; degree: string; year: string; semester: string;
  daily_hours: number; preferred_time: 'morning' | 'afternoon' | 'evening' | 'night';
  onboarding_completed: number;
  focus_minutes: number; short_break_minutes: number; long_break_minutes: number;
  notify_exam: number; notify_task: number; notify_plan: number; notify_achievement: number;
  avatar_file_id: string | null;
}
export interface Subject {
  id: string; name: string; code: string; description: string;
  importance: number; difficulty: number; understanding: number; color: string;
}
export interface Examination {
  id: string; subject_id: string | null; name: string; exam_date: string;
  exam_type: string; prep_status: 'not_started' | 'in_progress' | 'almost_ready' | 'ready'; notes: string;
  subject_name?: string | null; subject_color?: string | null;
}
export interface Task {
  id: string; subject_id: string | null; title: string; description: string;
  category: 'assignment' | 'revision' | 'exam_prep' | 'project' | 'reading' | 'personal';
  due_date: string | null; priority: 'low' | 'medium' | 'high'; estimated_minutes: number;
  status: 'pending' | 'done'; completed_at: string | null;
  subject_name?: string | null; subject_color?: string | null;
}
export interface TimetableEntry {
  id: string; subject_id: string | null; title: string;
  day_of_week: number; start_time: string; end_time: string;
  location: string; teacher: string; recurrence: 'weekly' | 'once'; once_date: string | null;
  subject_name?: string | null; subject_color?: string | null;
}
export interface TimetableException { id: string; entry_id: string; exception_date: string; action: string; }
export interface StudySession {
  id: string; plan_id: string | null; task_id: string | null; subject_id: string | null;
  title: string; session_date: string; start_time: string; end_time: string; minutes: number;
  priority: 'low' | 'medium' | 'high'; reason: string; status: 'pending' | 'completed' | 'skipped';
  subject_name?: string | null; subject_color?: string | null;
}
export interface Notification {
  id: string; type: string; title: string; body: string; read: number; created_at: string;
}
export interface DashboardData {
  user: { name: string }; date: string;
  classes: TimetableEntry[]; plan: StudySession[];
  exams: (Examination & { days_remaining: number })[];
  tasks: Task[];
  stats: {
    studied_minutes_week: number; sessions_completed_week: number; tasks_completed_week: number;
    tasks_done_total: number; tasks_total: number; streak: number;
  };
  buddy: string; unread_notifications: number;
}
export interface AnalyticsOverview {
  daily: { date: string; minutes: number }[];
  weekly: { label: string; start: string; minutes: number }[];
  subjectWise: { name: string; color: string; minutes: number }[];
  totals: {
    study_minutes: number; focus_minutes: number; total_minutes: number;
    sessions_completed: number; tasks_done: number; tasks_pending: number;
    active_days_30: number; streak: number; week_minutes: number; month_minutes: number; completion_rate: number;
  };
  recommendations: string[];
}
export interface Achievement {
  id: string; code: string; title: string; description: string; icon: string; kind: string; threshold: number;
  earned: boolean; earned_at: string | null;
}
export interface ChatConversation { id: string; title: string; created_at: string; updated_at: string; message_count: number; last_message: string | null; }
export interface ChatMessage { id: string; role: 'user' | 'assistant'; content: string; created_at: string; }
