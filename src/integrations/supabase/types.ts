export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      _bak_deact_stranded_20261208: {
        Row: {
          backed_up_at: string | null
          id: string | null
          is_active: boolean | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          id?: string | null
          is_active?: boolean | null
          updated_at?: string | null
        }
        Update: {
          backed_up_at?: string | null
          id?: string | null
          is_active?: boolean | null
          updated_at?: string | null
        }
        Relationships: []
      }
      _bak_sm_monthly_20261209: {
        Row: {
          activation_at: string | null
          assigned_day_of_week: number | null
          created_at: string | null
          created_by: string | null
          description: string | null
          display_order: number | null
          due_by_time: string | null
          enable_am_pm_division: boolean | null
          family_id: string | null
          frequency: string | null
          id: string | null
          is_active: boolean | null
          location_id: string | null
          lock_until_time: string | null
          position_filtering_enabled: boolean | null
          replaces_checklist_id: string | null
          requires_manager_approval: boolean | null
          schedule_day: number | null
          schedule_last_n: number | null
          schedule_mode: string | null
          schedule_period: string | null
          schedule_quarter_month: number | null
          schedule_repeats: boolean | null
          schedule_weekdays: number[] | null
          scheduled_date: string | null
          superseded_at: string | null
          template_type: string | null
          title: string | null
          updated_at: string | null
          visible_days_before_month_end: number | null
        }
        ComputedFields: never
        Insert: {
          activation_at?: string | null
          assigned_day_of_week?: number | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          display_order?: number | null
          due_by_time?: string | null
          enable_am_pm_division?: boolean | null
          family_id?: string | null
          frequency?: string | null
          id?: string | null
          is_active?: boolean | null
          location_id?: string | null
          lock_until_time?: string | null
          position_filtering_enabled?: boolean | null
          replaces_checklist_id?: string | null
          requires_manager_approval?: boolean | null
          schedule_day?: number | null
          schedule_last_n?: number | null
          schedule_mode?: string | null
          schedule_period?: string | null
          schedule_quarter_month?: number | null
          schedule_repeats?: boolean | null
          schedule_weekdays?: number[] | null
          scheduled_date?: string | null
          superseded_at?: string | null
          template_type?: string | null
          title?: string | null
          updated_at?: string | null
          visible_days_before_month_end?: number | null
        }
        Update: {
          activation_at?: string | null
          assigned_day_of_week?: number | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          display_order?: number | null
          due_by_time?: string | null
          enable_am_pm_division?: boolean | null
          family_id?: string | null
          frequency?: string | null
          id?: string | null
          is_active?: boolean | null
          location_id?: string | null
          lock_until_time?: string | null
          position_filtering_enabled?: boolean | null
          replaces_checklist_id?: string | null
          requires_manager_approval?: boolean | null
          schedule_day?: number | null
          schedule_last_n?: number | null
          schedule_mode?: string | null
          schedule_period?: string | null
          schedule_quarter_month?: number | null
          schedule_repeats?: boolean | null
          schedule_weekdays?: number[] | null
          scheduled_date?: string | null
          superseded_at?: string | null
          template_type?: string | null
          title?: string | null
          updated_at?: string | null
          visible_days_before_month_end?: number | null
        }
        Relationships: []
      }
      _bak_test_pin_assign_20261208: {
        Row: {
          backed_up_at: string | null
          full_name: string | null
          id: string | null
          pin_pending: string | null
          pin_pending_plaintext: string | null
          pin_pending_set_at: string | null
          pin_pending_set_by: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          full_name?: string | null
          id?: string | null
          pin_pending?: string | null
          pin_pending_plaintext?: string | null
          pin_pending_set_at?: string | null
          pin_pending_set_by?: string | null
        }
        Update: {
          backed_up_at?: string | null
          full_name?: string | null
          id?: string | null
          pin_pending?: string | null
          pin_pending_plaintext?: string | null
          pin_pending_set_at?: string | null
          pin_pending_set_by?: string | null
        }
        Relationships: []
      }
      ai_shadow_runs: {
        Row: {
          created_at: string
          id: string
          job: string
          primary_in: number | null
          primary_model: string
          primary_ms: number | null
          primary_out: number | null
          primary_output: string | null
          shadow_error: string | null
          shadow_in: number | null
          shadow_model: string
          shadow_ms: number | null
          shadow_out: number | null
          shadow_output: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          job: string
          primary_in?: number | null
          primary_model: string
          primary_ms?: number | null
          primary_out?: number | null
          primary_output?: string | null
          shadow_error?: string | null
          shadow_in?: number | null
          shadow_model: string
          shadow_ms?: number | null
          shadow_out?: number | null
          shadow_output?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          job?: string
          primary_in?: number | null
          primary_model?: string
          primary_ms?: number | null
          primary_out?: number | null
          primary_output?: string | null
          shadow_error?: string | null
          shadow_in?: number | null
          shadow_model?: string
          shadow_ms?: number | null
          shadow_out?: number | null
          shadow_output?: string | null
        }
        Relationships: []
      }
      alarm_task_completions: {
        Row: {
          completed_at: string
          completed_by: string | null
          created_at: string
          id: string
          interval_key: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          completed_by?: string | null
          created_at?: string
          id?: string
          interval_key: string
          task_id: string
        }
        Update: {
          completed_at?: string
          completed_by?: string | null
          created_at?: string
          id?: string
          interval_key?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "alarm_task_completions_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alarm_task_completions_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "temporary_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      alert_queue: {
        Row: {
          alert_type: string
          created_at: string
          dedup_key: string
          id: string
          location_id: string | null
          payload: NonNullable<Json>
          push_error: string | null
          push_sent: boolean
          push_sent_at: string | null
          retry_count: number
        }
        ComputedFields: never
        Insert: {
          alert_type: string
          created_at?: string
          dedup_key: string
          id?: string
          location_id?: string | null
          payload?: NonNullable<Json>
          push_error?: string | null
          push_sent?: boolean
          push_sent_at?: string | null
          retry_count?: number
        }
        Update: {
          alert_type?: string
          created_at?: string
          dedup_key?: string
          id?: string
          location_id?: string | null
          payload?: NonNullable<Json>
          push_error?: string | null
          push_sent?: boolean
          push_sent_at?: string | null
          retry_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "alert_queue_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      aloha_history_backfill_progress: {
        Row: {
          attempts: number
          error: string | null
          location_id: string
          sale_date: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          error?: string | null
          location_id: string
          sale_date: string
          status?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          error?: string | null
          location_id?: string
          sale_date?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "aloha_history_backfill_progress_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      aloha_sales_cache: {
        Row: {
          avg_ticket: number
          created_at: string
          fetched_at: string
          flagged_no_sales: boolean
          guest_count: number
          hourly_data: NonNullable<Json>
          id: string
          initial_projection: number | null
          living_projection: number | null
          location_id: string
          net_sales: number
          override_at: string | null
          override_by: string | null
          override_projection: number | null
          payments_data: Json | null
          product_mix: Json | null
          projected_sales: number | null
          sale_date: string
          validation_attempts: number
          validation_status: string | null
          yoy_hourly_data: Json | null
          yoy_net_sales: number | null
          yoy_sale_date: string | null
        }
        ComputedFields: never
        Insert: {
          avg_ticket?: number
          created_at?: string
          fetched_at?: string
          flagged_no_sales?: boolean
          guest_count?: number
          hourly_data?: NonNullable<Json>
          id?: string
          initial_projection?: number | null
          living_projection?: number | null
          location_id: string
          net_sales?: number
          override_at?: string | null
          override_by?: string | null
          override_projection?: number | null
          payments_data?: Json | null
          product_mix?: Json | null
          projected_sales?: number | null
          sale_date: string
          validation_attempts?: number
          validation_status?: string | null
          yoy_hourly_data?: Json | null
          yoy_net_sales?: number | null
          yoy_sale_date?: string | null
        }
        Update: {
          avg_ticket?: number
          created_at?: string
          fetched_at?: string
          flagged_no_sales?: boolean
          guest_count?: number
          hourly_data?: NonNullable<Json>
          id?: string
          initial_projection?: number | null
          living_projection?: number | null
          location_id?: string
          net_sales?: number
          override_at?: string | null
          override_by?: string | null
          override_projection?: number | null
          payments_data?: Json | null
          product_mix?: Json | null
          projected_sales?: number | null
          sale_date?: string
          validation_attempts?: number
          validation_status?: string | null
          yoy_hourly_data?: Json | null
          yoy_net_sales?: number | null
          yoy_sale_date?: string | null
        }
        Relationships: []
      }
      announcement_channels: {
        Row: {
          audience_config: NonNullable<Json>
          audience_type: string
          brand_id: string | null
          color: string | null
          created_at: string
          created_by: string | null
          description: string | null
          icon: string | null
          id: string
          is_active: boolean
          location_id: string | null
          name: string
          slug: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audience_config?: NonNullable<Json>
          audience_type?: string
          brand_id?: string | null
          color?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean
          location_id?: string | null
          name: string
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          audience_config?: NonNullable<Json>
          audience_type?: string
          brand_id?: string | null
          color?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean
          location_id?: string | null
          name?: string
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_channels_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_channels_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_comment_reactions: {
        Row: {
          comment_id: string
          created_at: string
          emoji: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          comment_id: string
          created_at?: string
          emoji: string
          id?: string
          user_id: string
        }
        Update: {
          comment_id?: string
          created_at?: string
          emoji?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_comment_reactions_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "announcement_comments"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_comments: {
        Row: {
          author_id: string
          body: string
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          media: NonNullable<Json>
          parent_comment_id: string | null
          post_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          media?: NonNullable<Json>
          parent_comment_id?: string | null
          post_id: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          media?: NonNullable<Json>
          parent_comment_id?: string | null
          post_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_comments_parent_comment_id_fkey"
            columns: ["parent_comment_id"]
            isOneToOne: false
            referencedRelation: "announcement_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "announcement_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_post_locations: {
        Row: {
          audience_type: string
          created_at: string
          location_id: string
          post_id: string
        }
        ComputedFields: never
        Insert: {
          audience_type?: string
          created_at?: string
          location_id: string
          post_id: string
        }
        Update: {
          audience_type?: string
          created_at?: string
          location_id?: string
          post_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_post_locations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_post_locations_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "announcement_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_posts: {
        Row: {
          allow_comments: boolean
          author_id: string
          badge_id: string | null
          body: string
          brand_id: string | null
          channel_id: string | null
          chat_id: string | null
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          is_announcement: boolean
          location_id: string | null
          media: NonNullable<Json>
          pinned: boolean
          pinned_at: string | null
          require_confirm: boolean
          subject: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allow_comments?: boolean
          author_id: string
          badge_id?: string | null
          body?: string
          brand_id?: string | null
          channel_id?: string | null
          chat_id?: string | null
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          is_announcement?: boolean
          location_id?: string | null
          media?: NonNullable<Json>
          pinned?: boolean
          pinned_at?: string | null
          require_confirm?: boolean
          subject?: string | null
          updated_at?: string
        }
        Update: {
          allow_comments?: boolean
          author_id?: string
          badge_id?: string | null
          body?: string
          brand_id?: string | null
          channel_id?: string | null
          chat_id?: string | null
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          is_announcement?: boolean
          location_id?: string | null
          media?: NonNullable<Json>
          pinned?: boolean
          pinned_at?: string | null
          require_confirm?: boolean
          subject?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_posts_badge_id_fkey"
            columns: ["badge_id"]
            isOneToOne: false
            referencedRelation: "feed_badges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_posts_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_posts_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "announcement_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_posts_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_posts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_reactions: {
        Row: {
          created_at: string
          emoji: string
          id: string
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_reactions_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "announcement_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_reads: {
        Row: {
          chat_id: string | null
          id: string
          opened_at: string
          post_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chat_id?: string | null
          id?: string
          opened_at?: string
          post_id?: string | null
          user_id: string
        }
        Update: {
          chat_id?: string | null
          id?: string
          opened_at?: string
          post_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_reads_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_reads_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "announcement_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcement_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_releases: {
        Row: {
          app: string
          created_at: string | null
          download_url: string
          id: string
          notes: string | null
          sha256: string
          version: string
        }
        ComputedFields: never
        Insert: {
          app?: string
          created_at?: string | null
          download_url: string
          id?: string
          notes?: string | null
          sha256: string
          version: string
        }
        Update: {
          app?: string
          created_at?: string | null
          download_url?: string
          id?: string
          notes?: string | null
          sha256?: string
          version?: string
        }
        Relationships: []
      }
      applicant_flags: {
        Row: {
          application_id: string
          created_at: string
          flag_color: Database["public"]["Enums"]["applicant_flag_color"]
          id: string
          reason: string | null
          set_by: string | null
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          flag_color?: Database["public"]["Enums"]["applicant_flag_color"]
          id?: string
          reason?: string | null
          set_by?: string | null
        }
        Update: {
          application_id?: string
          created_at?: string
          flag_color?: Database["public"]["Enums"]["applicant_flag_color"]
          id?: string
          reason?: string | null
          set_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "applicant_flags_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "job_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      applicant_notes: {
        Row: {
          application_id: string
          created_at: string
          created_by: string | null
          id: string
          note: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          note: string
        }
        Update: {
          application_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string
        }
        Relationships: [
          {
            foreignKeyName: "applicant_notes_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "job_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      applicant_push_subscriptions: {
        Row: {
          conversation_id: string
          created_at: string
          id: string
          platform: string
          subscription_data: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          id?: string
          platform?: string
          subscription_data: string
          updated_at?: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          id?: string
          platform?: string
          subscription_data?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "applicant_push_subscriptions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "hiring_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      application_notify_log: {
        Row: {
          application_id: string
          channel: string
          created_at: string
          id: string
          recipient: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          channel: string
          created_at?: string
          id?: string
          recipient: string
        }
        Update: {
          application_id?: string
          channel?: string
          created_at?: string
          id?: string
          recipient?: string
        }
        Relationships: [
          {
            foreignKeyName: "application_notify_log_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "job_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      auto_clock_out_log: {
        Row: {
          business_date: string
          clock_in_punch_id: string
          close_at: string | null
          detail: Json | null
          due_at: string | null
          first_seen: string
          id: string
          last_seen: string
          location_id: string
          mode: string
          planned_clock_out: string | null
          reason: string | null
          scheduled_end: string | null
          status: string
          time_punch_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          business_date: string
          clock_in_punch_id: string
          close_at?: string | null
          detail?: Json | null
          due_at?: string | null
          first_seen?: string
          id?: string
          last_seen?: string
          location_id: string
          mode: string
          planned_clock_out?: string | null
          reason?: string | null
          scheduled_end?: string | null
          status: string
          time_punch_id?: string | null
          user_id: string
        }
        Update: {
          business_date?: string
          clock_in_punch_id?: string
          close_at?: string | null
          detail?: Json | null
          due_at?: string | null
          first_seen?: string
          id?: string
          last_seen?: string
          location_id?: string
          mode?: string
          planned_clock_out?: string | null
          reason?: string | null
          scheduled_end?: string | null
          status?: string
          time_punch_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      auto_clock_out_settings: {
        Row: {
          id: boolean
          mode: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          mode?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: boolean
          mode?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      auto_deactivation_log: {
        Row: {
          actor: string | null
          at: string
          id: string
          location_id: string | null
          restored_at: string | null
          restored_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          at?: string
          id?: string
          location_id?: string | null
          restored_at?: string | null
          restored_by?: string | null
          user_id: string
        }
        Update: {
          actor?: string | null
          at?: string
          id?: string
          location_id?: string | null
          restored_at?: string | null
          restored_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      auto_punch_events: {
        Row: {
          clock_in_punch_id: string | null
          created_at: string
          id: string
          location_id: string
          punched_out_at: string
          reason: string
          scheduled_shift_end: string | null
          shift_hours: number | null
          store_close_time: string
          time_punch_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          clock_in_punch_id?: string | null
          created_at?: string
          id?: string
          location_id: string
          punched_out_at: string
          reason: string
          scheduled_shift_end?: string | null
          shift_hours?: number | null
          store_close_time: string
          time_punch_id?: string | null
          user_id: string
        }
        Update: {
          clock_in_punch_id?: string | null
          created_at?: string
          id?: string
          location_id?: string
          punched_out_at?: string
          reason?: string
          scheduled_shift_end?: string | null
          shift_hours?: number | null
          store_close_time?: string
          time_punch_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "auto_punch_events_clock_in_punch_id_fkey"
            columns: ["clock_in_punch_id"]
            isOneToOne: false
            referencedRelation: "time_punches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auto_punch_events_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auto_punch_events_time_punch_id_fkey"
            columns: ["time_punch_id"]
            isOneToOne: false
            referencedRelation: "time_punches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auto_punch_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      auto_punch_log: {
        Row: {
          cron_run_at: string
          id: string
          location_id: string
          notes: string | null
          processed_at: string
          processed_date: string
          punches_created: number
        }
        ComputedFields: never
        Insert: {
          cron_run_at?: string
          id?: string
          location_id: string
          notes?: string | null
          processed_at?: string
          processed_date: string
          punches_created?: number
        }
        Update: {
          cron_run_at?: string
          id?: string
          location_id?: string
          notes?: string | null
          processed_at?: string
          processed_date?: string
          punches_created?: number
        }
        Relationships: [
          {
            foreignKeyName: "auto_punch_log_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      availability_requests: {
        Row: {
          created_at: string
          denial_reason: string | null
          edited_at: string | null
          edited_by: string | null
          end_date: string | null
          end_time: string | null
          hours_requested: number
          id: string
          location_id: string | null
          notes: string | null
          request_type: string
          reviewed_at: string | null
          reviewed_by: string | null
          start_date: string
          start_time: string | null
          status: string
          status_before_withdraw: string | null
          time_scope: string
          updated_at: string
          user_id: string
          withdrawn_at: string | null
          withdrawn_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          denial_reason?: string | null
          edited_at?: string | null
          edited_by?: string | null
          end_date?: string | null
          end_time?: string | null
          hours_requested?: number
          id?: string
          location_id?: string | null
          notes?: string | null
          request_type: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          start_date: string
          start_time?: string | null
          status?: string
          status_before_withdraw?: string | null
          time_scope: string
          updated_at?: string
          user_id: string
          withdrawn_at?: string | null
          withdrawn_by?: string | null
        }
        Update: {
          created_at?: string
          denial_reason?: string | null
          edited_at?: string | null
          edited_by?: string | null
          end_date?: string | null
          end_time?: string | null
          hours_requested?: number
          id?: string
          location_id?: string | null
          notes?: string | null
          request_type?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          start_date?: string
          start_time?: string | null
          status?: string
          status_before_withdraw?: string | null
          time_scope?: string
          updated_at?: string
          user_id?: string
          withdrawn_at?: string | null
          withdrawn_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "availability_requests_edited_by_fkey"
            columns: ["edited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "availability_requests_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "availability_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "availability_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "availability_requests_withdrawn_by_fkey"
            columns: ["withdrawn_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bounced_emails: {
        Row: {
          bounce_count: number
          bounce_reason: string | null
          bounced_at: string
          created_at: string
          email_address: string
          first_bounced_at: string
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bounce_count?: number
          bounce_reason?: string | null
          bounced_at?: string
          created_at?: string
          email_address: string
          first_bounced_at?: string
          id?: string
          updated_at?: string
        }
        Update: {
          bounce_count?: number
          bounce_reason?: string | null
          bounced_at?: string
          created_at?: string
          email_address?: string
          first_bounced_at?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      brand_auto_deployment_log: {
        Row: {
          action: string
          brand_template_id: string
          deployed_at: string
          id: string
          inventory_item_id: string | null
          location_id: string
          recipe_ids: string[]
          triggered_by: string
        }
        ComputedFields: never
        Insert: {
          action?: string
          brand_template_id: string
          deployed_at?: string
          id?: string
          inventory_item_id?: string | null
          location_id: string
          recipe_ids?: string[]
          triggered_by?: string
        }
        Update: {
          action?: string
          brand_template_id?: string
          deployed_at?: string
          id?: string
          inventory_item_id?: string | null
          location_id?: string
          recipe_ids?: string[]
          triggered_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_auto_deployment_log_brand_template_id_fkey"
            columns: ["brand_template_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_auto_deployment_log_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_auto_deployment_log_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_deploy_trigger_log: {
        Row: {
          brand_id: string | null
          created_at: string
          id: string
          location_id: string | null
          phase: string
          request_id: number | null
          resolved_at: string | null
          response_body: string | null
          status_code: number | null
          template_id: string | null
          url: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          created_at?: string
          id?: string
          location_id?: string | null
          phase: string
          request_id?: number | null
          resolved_at?: string | null
          response_body?: string | null
          status_code?: number | null
          template_id?: string | null
          url: string
        }
        Update: {
          brand_id?: string | null
          created_at?: string
          id?: string
          location_id?: string | null
          phase?: string
          request_id?: number | null
          resolved_at?: string | null
          response_body?: string | null
          status_code?: number | null
          template_id?: string | null
          url?: string
        }
        Relationships: []
      }
      brand_event_categories: {
        Row: {
          brand_id: string
          color: string
          created_at: string | null
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          color?: string
          created_at?: string | null
          id?: string
          name: string
        }
        Update: {
          brand_id?: string
          color?: string
          created_at?: string | null
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_event_categories_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_integration_policies: {
        Row: {
          brand_id: string
          category: string
          created_at: string
          id: string
          integration_key: string
          is_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          category: string
          created_at?: string
          id?: string
          integration_key: string
          is_enabled?: boolean
          updated_at?: string
        }
        Update: {
          brand_id?: string
          category?: string
          created_at?: string
          id?: string
          integration_key?: string
          is_enabled?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_integration_policies_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_inventory_categories: {
        Row: {
          brand_id: string
          created_at: string
          display_order: number
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          created_at?: string
          display_order?: number
          id?: string
          name: string
        }
        Update: {
          brand_id?: string
          created_at?: string
          display_order?: number
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_inventory_categories_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_inventory_deployments: {
        Row: {
          calculated_baseline: number | null
          deployed_at: string
          deployed_by: string | null
          id: string
          inventory_item_id: string
          location_id: string
          needs_review: boolean
          review_reason: string | null
          template_id: string
          weight_per_unit: number | null
        }
        ComputedFields: never
        Insert: {
          calculated_baseline?: number | null
          deployed_at?: string
          deployed_by?: string | null
          id?: string
          inventory_item_id: string
          location_id: string
          needs_review?: boolean
          review_reason?: string | null
          template_id: string
          weight_per_unit?: number | null
        }
        Update: {
          calculated_baseline?: number | null
          deployed_at?: string
          deployed_by?: string | null
          id?: string
          inventory_item_id?: string
          location_id?: string
          needs_review?: boolean
          review_reason?: string | null
          template_id?: string
          weight_per_unit?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "brand_inventory_deployments_deployed_by_fkey"
            columns: ["deployed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_inventory_deployments_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_inventory_deployments_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_inventory_deployments_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_inventory_staging: {
        Row: {
          brand_id: string
          category: string | null
          created_at: string
          id: string
          item_number: string | null
          matched_template_id: string | null
          original_vendor_name: string | null
          pack_size: string | null
          product_name: string
          status: string
          vendor_source: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          category?: string | null
          created_at?: string
          id?: string
          item_number?: string | null
          matched_template_id?: string | null
          original_vendor_name?: string | null
          pack_size?: string | null
          product_name: string
          status?: string
          vendor_source?: string | null
        }
        Update: {
          brand_id?: string
          category?: string | null
          created_at?: string
          id?: string
          item_number?: string | null
          matched_template_id?: string | null
          original_vendor_name?: string | null
          pack_size?: string | null
          product_name?: string
          status?: string
          vendor_source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "brand_inventory_staging_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_inventory_staging_matched_template_id_fkey"
            columns: ["matched_template_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_inventory_templates: {
        Row: {
          archived_at: string | null
          auto_deploy_enabled: boolean
          brand_id: string
          category: string | null
          common_name: string | null
          count_unit: string | null
          count_units_per_case: number | null
          created_at: string
          created_by: string | null
          id: string
          is_free: boolean
          is_recipe: boolean
          is_weight_based: boolean
          item_number: string | null
          match_keywords: string[]
          pa_item_id: string | null
          pack_override_inner_qty: number | null
          pack_override_inner_type: string | null
          pack_override_outer_qty: number | null
          pack_override_outer_type: string | null
          pan_baseline_key: string | null
          pan_enabled_keys: string[] | null
          pan_overrides: Json | null
          pan_units_per_lb: number | null
          pan_units_per_unit: number | null
          product_group_name: string | null
          product_group_pos_categories: string[] | null
          product_group_pos_items: string[] | null
          product_name: string
          recipe_ingredients: Json | null
          recipe_yield_qty: number | null
          recipe_yield_unit: string | null
          shortcut_location_names: string[] | null
          source_item_id: string | null
          source_location_id: string | null
          status: string
          storage_location_name: string | null
          updated_at: string
          usage_rate: number | null
          usage_rate_manual_override: boolean | null
          usage_rate_mappings: Json | null
          usage_rate_unit: string | null
          vendor_source: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          auto_deploy_enabled?: boolean
          brand_id: string
          category?: string | null
          common_name?: string | null
          count_unit?: string | null
          count_units_per_case?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_free?: boolean
          is_recipe?: boolean
          is_weight_based?: boolean
          item_number?: string | null
          match_keywords?: string[]
          pa_item_id?: string | null
          pack_override_inner_qty?: number | null
          pack_override_inner_type?: string | null
          pack_override_outer_qty?: number | null
          pack_override_outer_type?: string | null
          pan_baseline_key?: string | null
          pan_enabled_keys?: string[] | null
          pan_overrides?: Json | null
          pan_units_per_lb?: number | null
          pan_units_per_unit?: number | null
          product_group_name?: string | null
          product_group_pos_categories?: string[] | null
          product_group_pos_items?: string[] | null
          product_name: string
          recipe_ingredients?: Json | null
          recipe_yield_qty?: number | null
          recipe_yield_unit?: string | null
          shortcut_location_names?: string[] | null
          source_item_id?: string | null
          source_location_id?: string | null
          status?: string
          storage_location_name?: string | null
          updated_at?: string
          usage_rate?: number | null
          usage_rate_manual_override?: boolean | null
          usage_rate_mappings?: Json | null
          usage_rate_unit?: string | null
          vendor_source?: string | null
        }
        Update: {
          archived_at?: string | null
          auto_deploy_enabled?: boolean
          brand_id?: string
          category?: string | null
          common_name?: string | null
          count_unit?: string | null
          count_units_per_case?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_free?: boolean
          is_recipe?: boolean
          is_weight_based?: boolean
          item_number?: string | null
          match_keywords?: string[]
          pa_item_id?: string | null
          pack_override_inner_qty?: number | null
          pack_override_inner_type?: string | null
          pack_override_outer_qty?: number | null
          pack_override_outer_type?: string | null
          pan_baseline_key?: string | null
          pan_enabled_keys?: string[] | null
          pan_overrides?: Json | null
          pan_units_per_lb?: number | null
          pan_units_per_unit?: number | null
          product_group_name?: string | null
          product_group_pos_categories?: string[] | null
          product_group_pos_items?: string[] | null
          product_name?: string
          recipe_ingredients?: Json | null
          recipe_yield_qty?: number | null
          recipe_yield_unit?: string | null
          shortcut_location_names?: string[] | null
          source_item_id?: string | null
          source_location_id?: string | null
          status?: string
          storage_location_name?: string | null
          updated_at?: string
          usage_rate?: number | null
          usage_rate_manual_override?: boolean | null
          usage_rate_mappings?: Json | null
          usage_rate_unit?: string | null
          vendor_source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "brand_inventory_templates_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_inventory_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_inventory_templates_source_item_id_fkey"
            columns: ["source_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_inventory_templates_source_location_id_fkey"
            columns: ["source_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_members: {
        Row: {
          brand_id: string
          brand_role: string
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          brand_role?: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          brand_id?: string
          brand_role?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_members_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_pack_configs: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          brand_template_id: string
          common_unit: string
          cost_per_common_unit: number | null
          count_units_per_case: number
          created_at: string
          id: string
          inner_qty: number | null
          inner_type: string | null
          label: string | null
          outer_qty: number
          outer_type: string
          show_cases: boolean
          show_common_unit: boolean
          show_inner_packs: boolean
          source: string | null
          source_evidence: NonNullable<Json>
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          brand_template_id: string
          common_unit: string
          cost_per_common_unit?: number | null
          count_units_per_case: number
          created_at?: string
          id?: string
          inner_qty?: number | null
          inner_type?: string | null
          label?: string | null
          outer_qty: number
          outer_type: string
          show_cases?: boolean
          show_common_unit?: boolean
          show_inner_packs?: boolean
          source?: string | null
          source_evidence?: NonNullable<Json>
          status?: string
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          brand_template_id?: string
          common_unit?: string
          cost_per_common_unit?: number | null
          count_units_per_case?: number
          created_at?: string
          id?: string
          inner_qty?: number | null
          inner_type?: string | null
          label?: string | null
          outer_qty?: number
          outer_type?: string
          show_cases?: boolean
          show_common_unit?: boolean
          show_inner_packs?: boolean
          source?: string | null
          source_evidence?: NonNullable<Json>
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_pack_configs_brand_template_id_fkey"
            columns: ["brand_template_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_vendor_mappings: {
        Row: {
          brand_template_id: string
          created_at: string
          id: string
          pack_override_inner_qty: number | null
          pack_override_inner_type: string | null
          pack_override_outer_qty: number | null
          pack_override_outer_type: string | null
          source_location_id: string | null
          territory: string | null
          vendor: string
          vendor_item_id: string
        }
        ComputedFields: never
        Insert: {
          brand_template_id: string
          created_at?: string
          id?: string
          pack_override_inner_qty?: number | null
          pack_override_inner_type?: string | null
          pack_override_outer_qty?: number | null
          pack_override_outer_type?: string | null
          source_location_id?: string | null
          territory?: string | null
          vendor: string
          vendor_item_id: string
        }
        Update: {
          brand_template_id?: string
          created_at?: string
          id?: string
          pack_override_inner_qty?: number | null
          pack_override_inner_type?: string | null
          pack_override_outer_qty?: number | null
          pack_override_outer_type?: string | null
          source_location_id?: string | null
          territory?: string | null
          vendor?: string
          vendor_item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_vendor_mappings_brand_template_id_fkey"
            columns: ["brand_template_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_vendor_mappings_source_location_id_fkey"
            columns: ["source_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      brands: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          last_vendor_gap_scan_at: string | null
          logo_url: string | null
          name: string
          pos_excluded_categories: string[]
          pos_included_overrides: string[]
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          last_vendor_gap_scan_at?: string | null
          logo_url?: string | null
          name: string
          pos_excluded_categories?: string[]
          pos_included_overrides?: string[]
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          last_vendor_gap_scan_at?: string | null
          logo_url?: string | null
          name?: string
          pos_excluded_categories?: string[]
          pos_included_overrides?: string[]
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      catering_orders: {
        Row: {
          completed_at: string | null
          completed_by: string | null
          contact_phone: string | null
          created_at: string
          created_by: string
          customer_name: string
          headcount: number | null
          id: string
          items: NonNullable<Json>
          location_id: string | null
          notes: string | null
          order_number: string | null
          pickup_date: string
          pickup_time: string
          source_url: string | null
          status: string
          total_price: number | null
          updated_at: string
          vendor: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          completed_by?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by: string
          customer_name: string
          headcount?: number | null
          id?: string
          items?: NonNullable<Json>
          location_id?: string | null
          notes?: string | null
          order_number?: string | null
          pickup_date: string
          pickup_time: string
          source_url?: string | null
          status?: string
          total_price?: number | null
          updated_at?: string
          vendor?: string | null
        }
        Update: {
          completed_at?: string | null
          completed_by?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string
          customer_name?: string
          headcount?: number | null
          id?: string
          items?: NonNullable<Json>
          location_id?: string | null
          notes?: string | null
          order_number?: string | null
          pickup_date?: string
          pickup_time?: string
          source_url?: string | null
          status?: string
          total_price?: number | null
          updated_at?: string
          vendor?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "catering_orders_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catering_orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catering_orders_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      certifications: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          certificate_url: string
          certification_type: string
          created_at: string
          expiration_date: string
          id: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          certificate_url: string
          certification_type: string
          created_at?: string
          expiration_date: string
          id?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          certificate_url?: string
          certification_type?: string
          created_at?: string
          expiration_date?: string
          id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "certifications_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      changelog_entries: {
        Row: {
          created_at: string
          description: string | null
          entry_date: string
          entry_type: string
          id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          entry_date?: string
          entry_type: string
          id?: string
          title: string
        }
        Update: {
          created_at?: string
          description?: string | null
          entry_date?: string
          entry_type?: string
          id?: string
          title?: string
        }
        Relationships: []
      }
      chat_members: {
        Row: {
          chat_id: string
          id: string
          is_pinned: boolean
          joined_at: string
          last_read_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chat_id: string
          id?: string
          is_pinned?: boolean
          joined_at?: string
          last_read_at?: string | null
          user_id: string
        }
        Update: {
          chat_id?: string
          id?: string
          is_pinned?: boolean
          joined_at?: string
          last_read_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_members_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chats: {
        Row: {
          created_at: string
          created_by: string
          group_image_url: string | null
          id: string
          is_announcement: boolean
          is_arcade: boolean
          is_group: boolean
          location_id: string | null
          location_ids: string[] | null
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          group_image_url?: string | null
          id?: string
          is_announcement?: boolean
          is_arcade?: boolean
          is_group?: boolean
          location_id?: string | null
          location_ids?: string[] | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          group_image_url?: string | null
          id?: string
          is_announcement?: boolean
          is_arcade?: boolean
          is_group?: boolean
          location_id?: string | null
          location_ids?: string[] | null
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chats_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chats_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_assignments: {
        Row: {
          approval_signature: string | null
          approved_at: string | null
          approved_by: string | null
          approver_roles: Database["public"]["Enums"]["app_role"][]
          approver_user_ids: string[]
          assigned_by: string | null
          assigned_date: string
          assignee_id: string
          checklist_id: string
          created_at: string
          id: string
          location_id: string | null
          manager_note: string | null
          session_id: string
          status: string
          submitted_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approval_signature?: string | null
          approved_at?: string | null
          approved_by?: string | null
          approver_roles?: Database["public"]["Enums"]["app_role"][]
          approver_user_ids?: string[]
          assigned_by?: string | null
          assigned_date: string
          assignee_id: string
          checklist_id: string
          created_at?: string
          id?: string
          location_id?: string | null
          manager_note?: string | null
          session_id?: string
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          approval_signature?: string | null
          approved_at?: string | null
          approved_by?: string | null
          approver_roles?: Database["public"]["Enums"]["app_role"][]
          approver_user_ids?: string[]
          assigned_by?: string | null
          assigned_date?: string
          assignee_id?: string
          checklist_id?: string
          created_at?: string
          id?: string
          location_id?: string | null
          manager_note?: string | null
          session_id?: string
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_assignments_checklist_id_fkey"
            columns: ["checklist_id"]
            isOneToOne: false
            referencedRelation: "checklists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_assignments_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_bulk_read_log: {
        Row: {
          created_at: string
          error: string | null
          file_bytes: number | null
          file_kind: string
          id: string
          location_id: string | null
          mime_type: string | null
          success: boolean
          task_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          file_bytes?: number | null
          file_kind: string
          id?: string
          location_id?: string | null
          mime_type?: string | null
          success?: boolean
          task_count?: number
          user_id: string
        }
        Update: {
          created_at?: string
          error?: string | null
          file_bytes?: number | null
          file_kind?: string
          id?: string
          location_id?: string | null
          mime_type?: string | null
          success?: boolean
          task_count?: number
          user_id?: string
        }
        Relationships: []
      }
      checklist_items: {
        Row: {
          assigned_role: Database["public"]["Enums"]["app_role"] | null
          assigned_user_id: string | null
          checklist_id: string
          created_at: string | null
          days_of_week: number[] | null
          deleted_at: string | null
          equipment_type: string | null
          forked_from_item_id: string | null
          id: string
          is_required: boolean | null
          item_type: string
          link_refs: NonNullable<Json>
          manager_shift: string | null
          options: Json | null
          order_index: number
          position: string | null
          question: string
          reference_image_url: string | null
          reference_image_urls: string[]
          reference_link: string | null
          reference_notes: string | null
          reference_video_url: string | null
          repeat_mode: string
          repeat_monthly_occurrence: number | null
          repeat_start_date: string | null
          requires_temperature_validation: boolean
          station_id: string | null
          temperature_alert_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          assigned_role?: Database["public"]["Enums"]["app_role"] | null
          assigned_user_id?: string | null
          checklist_id: string
          created_at?: string | null
          days_of_week?: number[] | null
          deleted_at?: string | null
          equipment_type?: string | null
          forked_from_item_id?: string | null
          id?: string
          is_required?: boolean | null
          item_type: string
          link_refs?: NonNullable<Json>
          manager_shift?: string | null
          options?: Json | null
          order_index: number
          position?: string | null
          question: string
          reference_image_url?: string | null
          reference_image_urls?: string[]
          reference_link?: string | null
          reference_notes?: string | null
          reference_video_url?: string | null
          repeat_mode?: string
          repeat_monthly_occurrence?: number | null
          repeat_start_date?: string | null
          requires_temperature_validation?: boolean
          station_id?: string | null
          temperature_alert_enabled?: boolean
        }
        Update: {
          assigned_role?: Database["public"]["Enums"]["app_role"] | null
          assigned_user_id?: string | null
          checklist_id?: string
          created_at?: string | null
          days_of_week?: number[] | null
          deleted_at?: string | null
          equipment_type?: string | null
          forked_from_item_id?: string | null
          id?: string
          is_required?: boolean | null
          item_type?: string
          link_refs?: NonNullable<Json>
          manager_shift?: string | null
          options?: Json | null
          order_index?: number
          position?: string | null
          question?: string
          reference_image_url?: string | null
          reference_image_urls?: string[]
          reference_link?: string | null
          reference_notes?: string | null
          reference_video_url?: string | null
          repeat_mode?: string
          repeat_monthly_occurrence?: number | null
          repeat_start_date?: string | null
          requires_temperature_validation?: boolean
          station_id?: string | null
          temperature_alert_enabled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "checklist_items_assigned_user_id_fkey"
            columns: ["assigned_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_items_checklist_id_fkey"
            columns: ["checklist_id"]
            isOneToOne: false
            referencedRelation: "checklists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_items_forked_from_item_id_fkey"
            columns: ["forked_from_item_id"]
            isOneToOne: false
            referencedRelation: "checklist_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_items_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "location_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_notification_logs: {
        Row: {
          checklist_id: string
          id: string
          location_id: string
          notification_type: string
          sent_at: string
          trigger_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          checklist_id: string
          id?: string
          location_id: string
          notification_type: string
          sent_at?: string
          trigger_user_id?: string | null
        }
        Update: {
          checklist_id?: string
          id?: string
          location_id?: string
          notification_type?: string
          sent_at?: string
          trigger_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "checklist_notification_logs_checklist_id_fkey"
            columns: ["checklist_id"]
            isOneToOne: false
            referencedRelation: "checklists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_notification_logs_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_notification_logs_trigger_user_id_fkey"
            columns: ["trigger_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_nudge_log: {
        Row: {
          batch_id: string
          business_date: string
          checklist_family_id: string
          checklist_id: string
          checklist_title: string
          created_at: string
          id: string
          location_id: string
          message_raw: string
          message_sent: string
          organization_id: string | null
          push_status: string
          recipient_id: string
          sender_id: string
          source: string
          template_id: string | null
        }
        ComputedFields: never
        Insert: {
          batch_id: string
          business_date: string
          checklist_family_id: string
          checklist_id: string
          checklist_title: string
          created_at?: string
          id?: string
          location_id: string
          message_raw: string
          message_sent: string
          organization_id?: string | null
          push_status?: string
          recipient_id: string
          sender_id: string
          source: string
          template_id?: string | null
        }
        Update: {
          batch_id?: string
          business_date?: string
          checklist_family_id?: string
          checklist_id?: string
          checklist_title?: string
          created_at?: string
          id?: string
          location_id?: string
          message_raw?: string
          message_sent?: string
          organization_id?: string | null
          push_status?: string
          recipient_id?: string
          sender_id?: string
          source?: string
          template_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "checklist_nudge_log_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_photo_archive_log: {
        Row: {
          action: string
          id: string
          new_size_bytes: number | null
          original_size_bytes: number | null
          processed_at: string
          response_id: string | null
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          action: string
          id?: string
          new_size_bytes?: number | null
          original_size_bytes?: number | null
          processed_at?: string
          response_id?: string | null
          storage_path: string
        }
        Update: {
          action?: string
          id?: string
          new_size_bytes?: number | null
          original_size_bytes?: number | null
          processed_at?: string
          response_id?: string | null
          storage_path?: string
        }
        Relationships: []
      }
      checklist_photo_fingerprints: {
        Row: {
          created_at: string
          id: string
          item_id: string | null
          location_id: string
          photo_hash: string
          submission_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          item_id?: string | null
          location_id: string
          photo_hash: string
          submission_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: string | null
          location_id?: string
          photo_hash?: string
          submission_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_photo_fingerprints_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_prep_completions: {
        Row: {
          business_date: string | null
          checklist_item_id: string
          completed_by: string | null
          created_at: string
          id: string
          inventory_item_id: string | null
          item_name: string
          location_id: string | null
          on_hand: number | null
          pan_key: string | null
          par_at_time: number | null
          prep_amount: number | null
          prep_row_id: string | null
          submission_id: string
          unit: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_date?: string | null
          checklist_item_id: string
          completed_by?: string | null
          created_at?: string
          id?: string
          inventory_item_id?: string | null
          item_name: string
          location_id?: string | null
          on_hand?: number | null
          pan_key?: string | null
          par_at_time?: number | null
          prep_amount?: number | null
          prep_row_id?: string | null
          submission_id: string
          unit?: string | null
          updated_at?: string
        }
        Update: {
          business_date?: string | null
          checklist_item_id?: string
          completed_by?: string | null
          created_at?: string
          id?: string
          inventory_item_id?: string | null
          item_name?: string
          location_id?: string | null
          on_hand?: number | null
          pan_key?: string | null
          par_at_time?: number | null
          prep_amount?: number | null
          prep_row_id?: string | null
          submission_id?: string
          unit?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_prep_completions_checklist_item_id_fkey"
            columns: ["checklist_item_id"]
            isOneToOne: false
            referencedRelation: "checklist_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_prep_completions_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_prep_completions_prep_row_id_fkey"
            columns: ["prep_row_id"]
            isOneToOne: false
            referencedRelation: "checklist_prep_rows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_prep_completions_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: false
            referencedRelation: "checklist_submissions"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_prep_rows: {
        Row: {
          checklist_item_id: string
          created_at: string
          id: string
          inventory_item_id: string | null
          item_name: string
          order_index: number
          pan_key: string | null
          par: number | null
          unit: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          checklist_item_id: string
          created_at?: string
          id?: string
          inventory_item_id?: string | null
          item_name: string
          order_index?: number
          pan_key?: string | null
          par?: number | null
          unit?: string | null
          updated_at?: string
        }
        Update: {
          checklist_item_id?: string
          created_at?: string
          id?: string
          inventory_item_id?: string | null
          item_name?: string
          order_index?: number
          pan_key?: string | null
          par?: number | null
          unit?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_prep_rows_checklist_item_id_fkey"
            columns: ["checklist_item_id"]
            isOneToOne: false
            referencedRelation: "checklist_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_prep_rows_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_responses: {
        Row: {
          assignment_id: string | null
          completed_by: string | null
          created_at: string | null
          extracted_temperature: number | null
          id: string
          item_id: string
          response_image_url: string | null
          response_image_urls: Json | null
          response_text: string | null
          submission_id: string
          temperature_ai_latest: number | null
          temperature_ai_original: number | null
          temperature_edited_at: string | null
          temperature_edited_by: string | null
          temperature_jump_baseline: number | null
          temperature_jump_flag: boolean | null
          temperature_last_scan_at: string | null
          temperature_previous: number | null
          temperature_read_coaching: string | null
          temperature_read_reason: string | null
          temperature_read_started_at: string | null
          temperature_read_status: string | null
          temperature_read_token: string | null
          temperature_scan_count: number | null
          temperature_unconfirmed: boolean
          temperature_valid: boolean | null
          temperature_validated_at: string | null
        }
        ComputedFields: never
        Insert: {
          assignment_id?: string | null
          completed_by?: string | null
          created_at?: string | null
          extracted_temperature?: number | null
          id?: string
          item_id: string
          response_image_url?: string | null
          response_image_urls?: Json | null
          response_text?: string | null
          submission_id: string
          temperature_ai_latest?: number | null
          temperature_ai_original?: number | null
          temperature_edited_at?: string | null
          temperature_edited_by?: string | null
          temperature_jump_baseline?: number | null
          temperature_jump_flag?: boolean | null
          temperature_last_scan_at?: string | null
          temperature_previous?: number | null
          temperature_read_coaching?: string | null
          temperature_read_reason?: string | null
          temperature_read_started_at?: string | null
          temperature_read_status?: string | null
          temperature_read_token?: string | null
          temperature_scan_count?: number | null
          temperature_unconfirmed?: boolean
          temperature_valid?: boolean | null
          temperature_validated_at?: string | null
        }
        Update: {
          assignment_id?: string | null
          completed_by?: string | null
          created_at?: string | null
          extracted_temperature?: number | null
          id?: string
          item_id?: string
          response_image_url?: string | null
          response_image_urls?: Json | null
          response_text?: string | null
          submission_id?: string
          temperature_ai_latest?: number | null
          temperature_ai_original?: number | null
          temperature_edited_at?: string | null
          temperature_edited_by?: string | null
          temperature_jump_baseline?: number | null
          temperature_jump_flag?: boolean | null
          temperature_last_scan_at?: string | null
          temperature_previous?: number | null
          temperature_read_coaching?: string | null
          temperature_read_reason?: string | null
          temperature_read_started_at?: string | null
          temperature_read_status?: string | null
          temperature_read_token?: string | null
          temperature_scan_count?: number | null
          temperature_unconfirmed?: boolean
          temperature_valid?: boolean | null
          temperature_validated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "checklist_responses_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "checklist_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_responses_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "checklist_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_responses_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: false
            referencedRelation: "checklist_submissions"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_role_tags: {
        Row: {
          checklist_id: string
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
        }
        ComputedFields: never
        Insert: {
          checklist_id: string
          created_at?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          checklist_id?: string
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: [
          {
            foreignKeyName: "checklist_role_tags_checklist_id_fkey"
            columns: ["checklist_id"]
            isOneToOne: false
            referencedRelation: "checklists"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_submissions: {
        Row: {
          approval_signature: string | null
          approved_at: string | null
          approved_by: string | null
          assignment_id: string | null
          checklist_id: string
          id: string
          location_id: string | null
          notes: string | null
          submitted_at: string | null
          submitted_by: string
        }
        ComputedFields: never
        Insert: {
          approval_signature?: string | null
          approved_at?: string | null
          approved_by?: string | null
          assignment_id?: string | null
          checklist_id: string
          id?: string
          location_id?: string | null
          notes?: string | null
          submitted_at?: string | null
          submitted_by: string
        }
        Update: {
          approval_signature?: string | null
          approved_at?: string | null
          approved_by?: string | null
          assignment_id?: string | null
          checklist_id?: string
          id?: string
          location_id?: string | null
          notes?: string | null
          submitted_at?: string | null
          submitted_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_submissions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_submissions_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "checklist_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_submissions_checklist_id_fkey"
            columns: ["checklist_id"]
            isOneToOne: false
            referencedRelation: "checklists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_submissions_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_submissions_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_user_tags: {
        Row: {
          checklist_id: string
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          checklist_id: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          checklist_id?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_user_tags_checklist_id_fkey"
            columns: ["checklist_id"]
            isOneToOne: false
            referencedRelation: "checklists"
            referencedColumns: ["id"]
          },
        ]
      }
      checklists: {
        Row: {
          activation_at: string | null
          assigned_day_of_week: number | null
          created_at: string | null
          created_by: string | null
          description: string | null
          display_order: number | null
          due_by_time: string | null
          enable_am_pm_division: boolean | null
          family_id: string | null
          frequency: string
          id: string
          is_active: boolean | null
          location_id: string | null
          lock_until_time: string | null
          position_filtering_enabled: boolean | null
          replaces_checklist_id: string | null
          requires_manager_approval: boolean
          schedule_day: number | null
          schedule_last_n: number | null
          schedule_mode: string | null
          schedule_period: string | null
          schedule_quarter_month: number | null
          schedule_repeats: boolean | null
          schedule_weekdays: number[] | null
          scheduled_date: string | null
          superseded_at: string | null
          template_type: string | null
          title: string
          updated_at: string | null
          visible_days_before_month_end: number | null
          checklist_period_kind: string | null
        }
        ComputedFields: "checklist_period_kind"
        Insert: {
          activation_at?: string | null
          assigned_day_of_week?: number | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          display_order?: number | null
          due_by_time?: string | null
          enable_am_pm_division?: boolean | null
          family_id?: string | null
          frequency: string
          id?: string
          is_active?: boolean | null
          location_id?: string | null
          lock_until_time?: string | null
          position_filtering_enabled?: boolean | null
          replaces_checklist_id?: string | null
          requires_manager_approval?: boolean
          schedule_day?: number | null
          schedule_last_n?: number | null
          schedule_mode?: string | null
          schedule_period?: string | null
          schedule_quarter_month?: number | null
          schedule_repeats?: boolean | null
          schedule_weekdays?: number[] | null
          scheduled_date?: string | null
          superseded_at?: string | null
          template_type?: string | null
          title: string
          updated_at?: string | null
          visible_days_before_month_end?: number | null
        }
        Update: {
          activation_at?: string | null
          assigned_day_of_week?: number | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          display_order?: number | null
          due_by_time?: string | null
          enable_am_pm_division?: boolean | null
          family_id?: string | null
          frequency?: string
          id?: string
          is_active?: boolean | null
          location_id?: string | null
          lock_until_time?: string | null
          position_filtering_enabled?: boolean | null
          replaces_checklist_id?: string | null
          requires_manager_approval?: boolean
          schedule_day?: number | null
          schedule_last_n?: number | null
          schedule_mode?: string | null
          schedule_period?: string | null
          schedule_quarter_month?: number | null
          schedule_repeats?: boolean | null
          schedule_weekdays?: number[] | null
          scheduled_date?: string | null
          superseded_at?: string | null
          template_type?: string | null
          title?: string
          updated_at?: string | null
          visible_days_before_month_end?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "checklists_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklists_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklists_replaces_checklist_id_fkey"
            columns: ["replaces_checklist_id"]
            isOneToOne: false
            referencedRelation: "checklists"
            referencedColumns: ["id"]
          },
        ]
      }
      client_debug_logs: {
        Row: {
          created_at: string
          id: string
          item_id: string | null
          location_id: string | null
          payload: Json | null
          submission_id: string | null
          tag: string
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          item_id?: string | null
          location_id?: string | null
          payload?: Json | null
          submission_id?: string | null
          tag: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: string | null
          location_id?: string | null
          payload?: Json | null
          submission_id?: string | null
          tag?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      clover_sales_cache: {
        Row: {
          avg_ticket: number
          created_at: string
          fetched_at: string
          flagged_no_sales: boolean
          guest_count: number
          hourly_data: NonNullable<Json>
          id: string
          initial_projection: number | null
          living_projection: number | null
          location_id: string
          net_sales: number
          override_at: string | null
          override_by: string | null
          override_projection: number | null
          payments_data: Json | null
          product_mix: Json | null
          projected_sales: number | null
          sale_date: string
          validation_attempts: number
          validation_status: string | null
          yoy_hourly_data: Json | null
          yoy_net_sales: number | null
          yoy_sale_date: string | null
        }
        ComputedFields: never
        Insert: {
          avg_ticket?: number
          created_at?: string
          fetched_at?: string
          flagged_no_sales?: boolean
          guest_count?: number
          hourly_data?: NonNullable<Json>
          id?: string
          initial_projection?: number | null
          living_projection?: number | null
          location_id: string
          net_sales?: number
          override_at?: string | null
          override_by?: string | null
          override_projection?: number | null
          payments_data?: Json | null
          product_mix?: Json | null
          projected_sales?: number | null
          sale_date: string
          validation_attempts?: number
          validation_status?: string | null
          yoy_hourly_data?: Json | null
          yoy_net_sales?: number | null
          yoy_sale_date?: string | null
        }
        Update: {
          avg_ticket?: number
          created_at?: string
          fetched_at?: string
          flagged_no_sales?: boolean
          guest_count?: number
          hourly_data?: NonNullable<Json>
          id?: string
          initial_projection?: number | null
          living_projection?: number | null
          location_id?: string
          net_sales?: number
          override_at?: string | null
          override_by?: string | null
          override_projection?: number | null
          payments_data?: Json | null
          product_mix?: Json | null
          projected_sales?: number | null
          sale_date?: string
          validation_attempts?: number
          validation_status?: string | null
          yoy_hourly_data?: Json | null
          yoy_net_sales?: number | null
          yoy_sale_date?: string | null
        }
        Relationships: []
      }
      croo_ai_briefing_reads: {
        Row: {
          briefing_id: string
          id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          briefing_id: string
          id?: string
          read_at?: string
          user_id: string
        }
        Update: {
          briefing_id?: string
          id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "croo_ai_briefing_reads_briefing_id_fkey"
            columns: ["briefing_id"]
            isOneToOne: false
            referencedRelation: "croo_ai_briefings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "croo_ai_briefing_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      croo_ai_briefings: {
        Row: {
          briefing_date: string
          content: string
          created_at: string
          id: string
          location_id: string
        }
        ComputedFields: never
        Insert: {
          briefing_date: string
          content: string
          created_at?: string
          id?: string
          location_id: string
        }
        Update: {
          briefing_date?: string
          content?: string
          created_at?: string
          id?: string
          location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "croo_ai_briefings_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      croo_cash_transactions: {
        Row: {
          amount: number
          created_at: string
          id: string
          is_weekend: boolean
          notes: string | null
          shift_date: string
          shift_offer_id: string | null
          transaction_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          is_weekend?: boolean
          notes?: string | null
          shift_date: string
          shift_offer_id?: string | null
          transaction_type: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          is_weekend?: boolean
          notes?: string | null
          shift_date?: string
          shift_offer_id?: string | null
          transaction_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "croo_cash_transactions_shift_offer_id_fkey"
            columns: ["shift_offer_id"]
            isOneToOne: false
            referencedRelation: "shift_offers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "croo_cash_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_reviews: {
        Row: {
          anonymous: boolean
          consent: boolean
          consent_at: string | null
          created_at: string
          display_attribution: string
          final_text: string
          id: string
          name: string
          near_match: boolean
          near_match_review_id: string | null
          near_match_score: number | null
          question_set: string
          raw_answers: NonNullable<Json>
          restaurant: string
          role: string
          status: string
        }
        ComputedFields: never
        Insert: {
          anonymous?: boolean
          consent: boolean
          consent_at?: string | null
          created_at?: string
          display_attribution: string
          final_text: string
          id?: string
          name: string
          near_match?: boolean
          near_match_review_id?: string | null
          near_match_score?: number | null
          question_set?: string
          raw_answers: NonNullable<Json>
          restaurant: string
          role: string
          status?: string
        }
        Update: {
          anonymous?: boolean
          consent?: boolean
          consent_at?: string | null
          created_at?: string
          display_attribution?: string
          final_text?: string
          id?: string
          name?: string
          near_match?: boolean
          near_match_review_id?: string | null
          near_match_score?: number | null
          question_set?: string
          raw_answers?: NonNullable<Json>
          restaurant?: string
          role?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_reviews_near_match_review_id_fkey"
            columns: ["near_match_review_id"]
            isOneToOne: false
            referencedRelation: "customer_reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_spot_count_items: {
        Row: {
          created_at: string
          id: string
          item_id: string
          previous_quantity: number | null
          quantity: number
          spot_count_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          item_id: string
          previous_quantity?: number | null
          quantity?: number
          spot_count_id: string
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: string
          previous_quantity?: number | null
          quantity?: number
          spot_count_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_spot_count_items_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_spot_count_items_spot_count_id_fkey"
            columns: ["spot_count_id"]
            isOneToOne: false
            referencedRelation: "daily_spot_counts"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_spot_counts: {
        Row: {
          completed_at: string | null
          count_date: string
          counted_by: string | null
          created_at: string
          id: string
          location_id: string
          notes: string | null
          started_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          count_date: string
          counted_by?: string | null
          created_at?: string
          id?: string
          location_id: string
          notes?: string | null
          started_at?: string
        }
        Update: {
          completed_at?: string | null
          count_date?: string
          counted_by?: string | null
          created_at?: string
          id?: string
          location_id?: string
          notes?: string | null
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_spot_counts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_summary_logs: {
        Row: {
          id: string
          location_id: string
          recipient_count: number | null
          sent_at: string
          summary_date: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          location_id: string
          recipient_count?: number | null
          sent_at?: string
          summary_date: string
        }
        Update: {
          id?: string
          location_id?: string
          recipient_count?: number | null
          sent_at?: string
          summary_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_summary_logs_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_tips: {
        Row: {
          created_at: string
          fetched_at: string
          id: string
          location_id: string
          tip_date: string
          total_cash_tips: number
          total_cc_tips: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fetched_at?: string
          id?: string
          location_id: string
          tip_date: string
          total_cash_tips?: number
          total_cc_tips?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          fetched_at?: string
          id?: string
          location_id?: string
          tip_date?: string
          total_cash_tips?: number
          total_cc_tips?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_tips_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      dashboard_widgets: {
        Row: {
          accent_color: string | null
          audience_roles: Database["public"]["Enums"]["app_role"][] | null
          authority_scope: string
          brand_id: string | null
          config: NonNullable<Json>
          created_at: string
          created_by: string
          display_order: number
          hidden_for_user_ids: string[]
          id: string
          is_active: boolean
          location_id: string | null
          organization_id: string | null
          reference_id: string | null
          title: string | null
          updated_at: string
          widget_size: string
          widget_type: string
        }
        ComputedFields: never
        Insert: {
          accent_color?: string | null
          audience_roles?: Database["public"]["Enums"]["app_role"][] | null
          authority_scope: string
          brand_id?: string | null
          config?: NonNullable<Json>
          created_at?: string
          created_by: string
          display_order?: number
          hidden_for_user_ids?: string[]
          id?: string
          is_active?: boolean
          location_id?: string | null
          organization_id?: string | null
          reference_id?: string | null
          title?: string | null
          updated_at?: string
          widget_size?: string
          widget_type: string
        }
        Update: {
          accent_color?: string | null
          audience_roles?: Database["public"]["Enums"]["app_role"][] | null
          authority_scope?: string
          brand_id?: string | null
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string
          display_order?: number
          hidden_for_user_ids?: string[]
          id?: string
          is_active?: boolean
          location_id?: string | null
          organization_id?: string | null
          reference_id?: string | null
          title?: string | null
          updated_at?: string
          widget_size?: string
          widget_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "dashboard_widgets_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dashboard_widgets_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dashboard_widgets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      dashboard_widgets_bak_20261101: {
        Row: {
          accent_color: string | null
          audience_roles: Database["public"]["Enums"]["app_role"][] | null
          authority_scope: string | null
          brand_id: string | null
          config: Json | null
          created_at: string | null
          created_by: string | null
          display_order: number | null
          hidden_for_user_ids: string[] | null
          id: string | null
          is_active: boolean | null
          location_id: string | null
          organization_id: string | null
          reference_id: string | null
          title: string | null
          updated_at: string | null
          widget_size: string | null
          widget_type: string | null
        }
        ComputedFields: never
        Insert: {
          accent_color?: string | null
          audience_roles?: Database["public"]["Enums"]["app_role"][] | null
          authority_scope?: string | null
          brand_id?: string | null
          config?: Json | null
          created_at?: string | null
          created_by?: string | null
          display_order?: number | null
          hidden_for_user_ids?: string[] | null
          id?: string | null
          is_active?: boolean | null
          location_id?: string | null
          organization_id?: string | null
          reference_id?: string | null
          title?: string | null
          updated_at?: string | null
          widget_size?: string | null
          widget_type?: string | null
        }
        Update: {
          accent_color?: string | null
          audience_roles?: Database["public"]["Enums"]["app_role"][] | null
          authority_scope?: string | null
          brand_id?: string | null
          config?: Json | null
          created_at?: string | null
          created_by?: string | null
          display_order?: number | null
          hidden_for_user_ids?: string[] | null
          id?: string | null
          is_active?: boolean | null
          location_id?: string | null
          organization_id?: string | null
          reference_id?: string | null
          title?: string | null
          updated_at?: string | null
          widget_size?: string | null
          widget_type?: string | null
        }
        Relationships: []
      }
      data_point_registry: {
        Row: {
          canonical_column: string | null
          canonical_table: string | null
          category: string
          description: string | null
          key: string
          label: string
          notes: string | null
          readers: string[]
          refresh_cadence: string | null
          sot_ref: string | null
          sot_status: string
          sources: NonNullable<Json>
          unit: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          canonical_column?: string | null
          canonical_table?: string | null
          category: string
          description?: string | null
          key: string
          label: string
          notes?: string | null
          readers?: string[]
          refresh_cadence?: string | null
          sot_ref?: string | null
          sot_status: string
          sources?: NonNullable<Json>
          unit?: string | null
          updated_at?: string | null
        }
        Update: {
          canonical_column?: string | null
          canonical_table?: string | null
          category?: string
          description?: string | null
          key?: string
          label?: string
          notes?: string | null
          readers?: string[]
          refresh_cadence?: string | null
          sot_ref?: string | null
          sot_status?: string
          sources?: NonNullable<Json>
          unit?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      db_stall_activity: {
        Row: {
          application_name: string | null
          backend_type: string | null
          blocked_by: number[] | null
          episode_id: number | null
          id: number
          pid: number
          query_id: number | null
          query_norm: string | null
          reading_id: number
          role_name: string | null
          source: string
          state: string | null
          stmt_secs: number | null
          taken_at: string
          wait_event: string | null
          wait_event_type: string | null
          xact_secs: number | null
        }
        ComputedFields: never
        Insert: {
          application_name?: string | null
          backend_type?: string | null
          blocked_by?: number[] | null
          episode_id?: number | null
          id?: never
          pid: number
          query_id?: number | null
          query_norm?: string | null
          reading_id: number
          role_name?: string | null
          source: string
          state?: string | null
          stmt_secs?: number | null
          taken_at: string
          wait_event?: string | null
          wait_event_type?: string | null
          xact_secs?: number | null
        }
        Update: {
          application_name?: string | null
          backend_type?: string | null
          blocked_by?: number[] | null
          episode_id?: number | null
          id?: never
          pid?: number
          query_id?: number | null
          query_norm?: string | null
          reading_id?: number
          role_name?: string | null
          source?: string
          state?: string | null
          stmt_secs?: number | null
          taken_at?: string
          wait_event?: string | null
          wait_event_type?: string | null
          xact_secs?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "db_stall_activity_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "db_stall_readings"
            referencedColumns: ["id"]
          },
        ]
      }
      db_stall_episodes: {
        Row: {
          id: number
          last_seen_at: string
          max_active: number
          max_commit_ms: number
          max_connections: number
          max_late_ms: number
          max_lock_waiters: number
          max_stmt_secs: number
          reading_count: number
          reasons: string[]
          started_at: string
        }
        ComputedFields: never
        Insert: {
          id?: never
          last_seen_at: string
          max_active?: number
          max_commit_ms?: number
          max_connections?: number
          max_late_ms?: number
          max_lock_waiters?: number
          max_stmt_secs?: number
          reading_count?: number
          reasons: string[]
          started_at: string
        }
        Update: {
          id?: never
          last_seen_at?: string
          max_active?: number
          max_commit_ms?: number
          max_connections?: number
          max_late_ms?: number
          max_lock_waiters?: number
          max_stmt_secs?: number
          reading_count?: number
          reasons?: string[]
          started_at?: string
        }
        Relationships: []
      }
      db_stall_failed_jobs: {
        Row: {
          copied_at: string
          end_time: string | null
          jobid: number | null
          jobname: string | null
          return_message: string | null
          runid: number
          start_time: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          copied_at?: string
          end_time?: string | null
          jobid?: number | null
          jobname?: string | null
          return_message?: string | null
          runid: number
          start_time?: string | null
          status?: string | null
        }
        Update: {
          copied_at?: string
          end_time?: string | null
          jobid?: number | null
          jobname?: string | null
          return_message?: string | null
          runid?: number
          start_time?: string | null
          status?: string | null
        }
        Relationships: []
      }
      db_stall_gaps: {
        Row: {
          gap_end: string
          gap_seconds: number
          gap_start: string
          id: number
        }
        ComputedFields: never
        Insert: {
          gap_end: string
          gap_seconds: number
          gap_start: string
          id?: never
        }
        Update: {
          gap_end?: string
          gap_seconds?: number
          gap_start?: string
          id?: never
        }
        Relationships: []
      }
      db_stall_heartbeat: {
        Row: {
          id: boolean
          last_cleanup_at: string | null
          last_failed_runid: number | null
          last_run_ended_at: string | null
          last_run_started_at: string | null
          last_tick_at: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          last_cleanup_at?: string | null
          last_failed_runid?: number | null
          last_run_ended_at?: string | null
          last_run_started_at?: string | null
          last_tick_at?: string | null
        }
        Update: {
          id?: boolean
          last_cleanup_at?: string | null
          last_failed_runid?: number | null
          last_run_ended_at?: string | null
          last_run_started_at?: string | null
          last_tick_at?: string | null
        }
        Relationships: []
      }
      db_stall_minutes: {
        Row: {
          housekeeping_note: string | null
          id: number
          last_error: string | null
          late_ticks: number
          max_active: number
          max_commit_ms: number
          max_connections: number
          max_idle_in_tx: number
          max_late_ms: number
          max_lock_waiters: number
          max_read_ms: number
          max_stmt_secs: number
          minute_start: string
          notable_ticks: number
          reading_errors: number
          run_ended_at: string
          run_started_at: string
          ticks: number
        }
        ComputedFields: never
        Insert: {
          housekeeping_note?: string | null
          id?: never
          last_error?: string | null
          late_ticks: number
          max_active: number
          max_commit_ms: number
          max_connections: number
          max_idle_in_tx: number
          max_late_ms: number
          max_lock_waiters: number
          max_read_ms: number
          max_stmt_secs: number
          minute_start: string
          notable_ticks: number
          reading_errors: number
          run_ended_at: string
          run_started_at: string
          ticks: number
        }
        Update: {
          housekeeping_note?: string | null
          id?: never
          last_error?: string | null
          late_ticks?: number
          max_active?: number
          max_commit_ms?: number
          max_connections?: number
          max_idle_in_tx?: number
          max_late_ms?: number
          max_lock_waiters?: number
          max_read_ms?: number
          max_stmt_secs?: number
          minute_start?: string
          notable_ticks?: number
          reading_errors?: number
          run_ended_at?: string
          run_started_at?: string
          ticks?: number
        }
        Relationships: []
      }
      db_stall_readings: {
        Row: {
          active: number
          commit_ms: number
          connections: number
          episode_id: number | null
          id: number
          idle_in_tx: number
          idle_tx_secs: number
          late_ms: number
          lock_waiters: number
          read_ms: number
          reasons: string[]
          stmt_secs: number
          taken_at: string
          tick_no: number
        }
        ComputedFields: never
        Insert: {
          active: number
          commit_ms: number
          connections: number
          episode_id?: number | null
          id?: never
          idle_in_tx: number
          idle_tx_secs: number
          late_ms: number
          lock_waiters: number
          read_ms: number
          reasons: string[]
          stmt_secs: number
          taken_at: string
          tick_no: number
        }
        Update: {
          active?: number
          commit_ms?: number
          connections?: number
          episode_id?: number | null
          id?: never
          idle_in_tx?: number
          idle_tx_secs?: number
          late_ms?: number
          lock_waiters?: number
          read_ms?: number
          reasons?: string[]
          stmt_secs?: number
          taken_at?: string
          tick_no?: number
        }
        Relationships: []
      }
      db_stall_slow_queries: {
        Row: {
          application_name: string | null
          duration_secs: number
          first_seen_at: string
          id: number
          last_seen_at: string
          others_active: number
          others_lock_waiting: number
          others_waiting: number
          pid: number
          query_id: number | null
          query_start: string
          query_text: string | null
          recorder_late_ms: number
          samples: number
          state: string | null
          text_source: string
          usename: string | null
          wait_event: string | null
          wait_event_type: string | null
        }
        ComputedFields: never
        Insert: {
          application_name?: string | null
          duration_secs: number
          first_seen_at: string
          id?: never
          last_seen_at: string
          others_active?: number
          others_lock_waiting?: number
          others_waiting?: number
          pid: number
          query_id?: number | null
          query_start: string
          query_text?: string | null
          recorder_late_ms?: number
          samples?: number
          state?: string | null
          text_source?: string
          usename?: string | null
          wait_event?: string | null
          wait_event_type?: string | null
        }
        Update: {
          application_name?: string | null
          duration_secs?: number
          first_seen_at?: string
          id?: never
          last_seen_at?: string
          others_active?: number
          others_lock_waiting?: number
          others_waiting?: number
          pid?: number
          query_id?: number | null
          query_start?: string
          query_text?: string | null
          recorder_late_ms?: number
          samples?: number
          state?: string | null
          text_source?: string
          usename?: string | null
          wait_event?: string | null
          wait_event_type?: string | null
        }
        Relationships: []
      }
      dow_sales_profile: {
        Row: {
          avg_net_sales: number
          computed_at: string
          day_of_week: number
          id: string
          location_id: string
          max_net_sales: number | null
          min_net_sales: number | null
          share_of_week: number
          stddev: number | null
          weeks_in_sample: number
        }
        ComputedFields: never
        Insert: {
          avg_net_sales: number
          computed_at?: string
          day_of_week: number
          id?: string
          location_id: string
          max_net_sales?: number | null
          min_net_sales?: number | null
          share_of_week: number
          stddev?: number | null
          weeks_in_sample: number
        }
        Update: {
          avg_net_sales?: number
          computed_at?: string
          day_of_week?: number
          id?: string
          location_id?: string
          max_net_sales?: number | null
          min_net_sales?: number | null
          share_of_week?: number
          stddev?: number | null
          weeks_in_sample?: number
        }
        Relationships: [
          {
            foreignKeyName: "dow_sales_profile_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_queue: {
        Row: {
          created_at: string
          dedup_key: string | null
          email_type: string | null
          from_address: string
          html: string
          id: string
          last_error: string | null
          location_id: string | null
          metadata: Json | null
          retry_count: number
          sent_at: string | null
          source: string | null
          status: string
          subject: string
          target_date: string | null
          to_addresses: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dedup_key?: string | null
          email_type?: string | null
          from_address?: string
          html: string
          id?: string
          last_error?: string | null
          location_id?: string | null
          metadata?: Json | null
          retry_count?: number
          sent_at?: string | null
          source?: string | null
          status?: string
          subject: string
          target_date?: string | null
          to_addresses: string[]
        }
        Update: {
          created_at?: string
          dedup_key?: string | null
          email_type?: string | null
          from_address?: string
          html?: string
          id?: string
          last_error?: string | null
          location_id?: string | null
          metadata?: Json | null
          retry_count?: number
          sent_at?: string | null
          source?: string | null
          status?: string
          subject?: string
          target_date?: string | null
          to_addresses?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "email_queue_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      employee_notes: {
        Row: {
          created_at: string
          created_by: string
          id: string
          note: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          note: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          note?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_notes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_notes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_salary: {
        Row: {
          created_at: string
          created_by: string | null
          effective_from: string
          effective_to: string | null
          ended_by_deactivation: boolean
          id: string
          location_id: string
          updated_at: string
          user_id: string
          weekly_salary: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_from: string
          effective_to?: string | null
          ended_by_deactivation?: boolean
          id?: string
          location_id: string
          updated_at?: string
          user_id: string
          weekly_salary: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          effective_to?: string | null
          ended_by_deactivation?: boolean
          id?: string
          location_id?: string
          updated_at?: string
          user_id?: string
          weekly_salary?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_salary_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_salary_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_salary_split: {
        Row: {
          created_at: string
          location_id: string
          percentage: number
          salary_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          location_id: string
          percentage: number
          salary_id: string
        }
        Update: {
          created_at?: string
          location_id?: string
          percentage?: number
          salary_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_salary_split_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_salary_split_salary_id_fkey"
            columns: ["salary_id"]
            isOneToOne: false
            referencedRelation: "employee_salary"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_writeup_reasons: {
        Row: {
          created_at: string
          display_order: number | null
          id: string
          is_active: boolean | null
          location_id: string | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number | null
          id?: string
          is_active?: boolean | null
          location_id?: string | null
          reason: string
        }
        Update: {
          created_at?: string
          display_order?: number | null
          id?: string
          is_active?: boolean | null
          location_id?: string | null
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_writeup_reasons_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_writeups: {
        Row: {
          consent_confirmed_at: string | null
          created_at: string
          created_by: string
          employee_id: string
          family_id: string | null
          id: string
          is_final_warning: boolean
          issue_description: string | null
          location_id: string
          next_steps: string | null
          notes_bullets: Json | null
          photo_url: string | null
          reason: string
          recording_duration_seconds: number | null
          signature_url: string | null
          signed_at: string | null
          stt_model_used: string | null
          task_id: string | null
          transcript_text: string | null
          updated_at: string
          viewed_at: string | null
        }
        ComputedFields: never
        Insert: {
          consent_confirmed_at?: string | null
          created_at?: string
          created_by: string
          employee_id: string
          family_id?: string | null
          id?: string
          is_final_warning?: boolean
          issue_description?: string | null
          location_id: string
          next_steps?: string | null
          notes_bullets?: Json | null
          photo_url?: string | null
          reason: string
          recording_duration_seconds?: number | null
          signature_url?: string | null
          signed_at?: string | null
          stt_model_used?: string | null
          task_id?: string | null
          transcript_text?: string | null
          updated_at?: string
          viewed_at?: string | null
        }
        Update: {
          consent_confirmed_at?: string | null
          created_at?: string
          created_by?: string
          employee_id?: string
          family_id?: string | null
          id?: string
          is_final_warning?: boolean
          issue_description?: string | null
          location_id?: string
          next_steps?: string | null
          notes_bullets?: Json | null
          photo_url?: string | null
          reason?: string
          recording_duration_seconds?: number | null
          signature_url?: string | null
          signed_at?: string | null
          stt_model_used?: string | null
          task_id?: string | null
          transcript_text?: string | null
          updated_at?: string
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_writeups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_writeups_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_writeups_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_writeups_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "temporary_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment_check_alerts: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          acknowledged_by_name: string | null
          created_at: string
          equipment_type: string | null
          first_failed_day: string
          id: string
          item_id: string | null
          last_failed_day: string
          location_id: string
          location_name: string
          readings: NonNullable<Json>
          timezone: string | null
          unit_key: string
          unit_name: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          acknowledged_by_name?: string | null
          created_at?: string
          equipment_type?: string | null
          first_failed_day: string
          id?: string
          item_id?: string | null
          last_failed_day: string
          location_id: string
          location_name: string
          readings?: NonNullable<Json>
          timezone?: string | null
          unit_key: string
          unit_name: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          acknowledged_by_name?: string | null
          created_at?: string
          equipment_type?: string | null
          first_failed_day?: string
          id?: string
          item_id?: string | null
          last_failed_day?: string
          location_id?: string
          location_name?: string
          readings?: NonNullable<Json>
          timezone?: string | null
          unit_key?: string
          unit_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "equipment_check_alerts_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "checklist_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_check_alerts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      event_attendees: {
        Row: {
          created_at: string
          created_by: string | null
          event_id: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          event_id: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          event_id?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_attendees_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_attendees_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "schedule_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_attendees_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      event_categories: {
        Row: {
          color: string
          created_at: string | null
          id: string
          location_id: string | null
          name: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string | null
          id?: string
          location_id?: string | null
          name: string
        }
        Update: {
          color?: string
          created_at?: string | null
          id?: string
          location_id?: string | null
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_categories_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      event_task_completions: {
        Row: {
          completed_at: string
          completed_by: string
          completed_date: string
          event_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          completed_by: string
          completed_date: string
          event_id: string
          id?: string
        }
        Update: {
          completed_at?: string
          completed_by?: string
          completed_date?: string
          event_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_task_completions_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_task_completions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "schedule_events"
            referencedColumns: ["id"]
          },
        ]
      }
      feed_badges: {
        Row: {
          brand_id: string | null
          color: string | null
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          label: string
          location_id: string | null
          sort_order: number
          tier: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          color?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          label: string
          location_id?: string | null
          sort_order?: number
          tier: string
        }
        Update: {
          brand_id?: string | null
          color?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          label?: string
          location_id?: string | null
          sort_order?: number
          tier?: string
        }
        Relationships: [
          {
            foreignKeyName: "feed_badges_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feed_badges_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      food_safety_audits: {
        Row: {
          audit_date: string
          audit_url: string
          created_at: string
          first_priority_corrected: number[] | null
          first_priority_items: Json | null
          id: string
          item_corrections: Json | null
          location_id: string
          manager_name: string | null
          notes: string | null
          second_priority_corrected: number[] | null
          second_priority_items: Json | null
          summary_extracted_at: string | null
          third_priority_corrected: number[] | null
          third_priority_items: Json | null
          updated_at: string
          uploaded_by: string
          visit_score: string | null
        }
        ComputedFields: never
        Insert: {
          audit_date: string
          audit_url: string
          created_at?: string
          first_priority_corrected?: number[] | null
          first_priority_items?: Json | null
          id?: string
          item_corrections?: Json | null
          location_id: string
          manager_name?: string | null
          notes?: string | null
          second_priority_corrected?: number[] | null
          second_priority_items?: Json | null
          summary_extracted_at?: string | null
          third_priority_corrected?: number[] | null
          third_priority_items?: Json | null
          updated_at?: string
          uploaded_by: string
          visit_score?: string | null
        }
        Update: {
          audit_date?: string
          audit_url?: string
          created_at?: string
          first_priority_corrected?: number[] | null
          first_priority_items?: Json | null
          id?: string
          item_corrections?: Json | null
          location_id?: string
          manager_name?: string | null
          notes?: string | null
          second_priority_corrected?: number[] | null
          second_priority_items?: Json | null
          summary_extracted_at?: string | null
          third_priority_corrected?: number[] | null
          third_priority_items?: Json | null
          updated_at?: string
          uploaded_by?: string
          visit_score?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "food_safety_audits_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "food_safety_audits_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      game_high_scores: {
        Row: {
          created_at: string
          game_type: string
          id: string
          score: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          game_type: string
          id?: string
          score: number
          user_id: string
        }
        Update: {
          created_at?: string
          game_type?: string
          id?: string
          score?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_high_scores_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      goal_engine_runs: {
        Row: {
          days_written: number | null
          error: string | null
          local_run_date: string
          location_id: string
          ran_at: string
          source: string
          week_adj: number | null
          window_end: string | null
          window_start: string | null
          wrote_planning: boolean
        }
        ComputedFields: never
        Insert: {
          days_written?: number | null
          error?: string | null
          local_run_date: string
          location_id: string
          ran_at?: string
          source?: string
          week_adj?: number | null
          window_end?: string | null
          window_start?: string | null
          wrote_planning?: boolean
        }
        Update: {
          days_written?: number | null
          error?: string | null
          local_run_date?: string
          location_id?: string
          ran_at?: string
          source?: string
          week_adj?: number | null
          window_end?: string | null
          window_start?: string | null
          wrote_planning?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "goal_engine_runs_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      hiring_conversations: {
        Row: {
          access_token: string
          application_id: string
          created_at: string
          id: string
          last_read_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_token?: string
          application_id: string
          created_at?: string
          id?: string
          last_read_at?: string | null
          updated_at?: string
        }
        Update: {
          access_token?: string
          application_id?: string
          created_at?: string
          id?: string
          last_read_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hiring_conversations_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "job_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      hiring_messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          id: string
          sender_id: string | null
          sender_type: string
        }
        ComputedFields: never
        Insert: {
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          sender_id?: string | null
          sender_type: string
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          sender_id?: string | null
          sender_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "hiring_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "hiring_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hiring_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      holidays: {
        Row: {
          created_at: string
          holiday_date: string
          holiday_name: string
          holiday_type: string
          id: string
          is_recurring: boolean
          location_id: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          holiday_date: string
          holiday_name: string
          holiday_type?: string
          id?: string
          is_recurring?: boolean
          location_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          holiday_date?: string
          holiday_name?: string
          holiday_type?: string
          id?: string
          is_recurring?: boolean
          location_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "holidays_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "holidays_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      i9_audit_log: {
        Row: {
          action: string
          created_at: string
          document_type: Database["public"]["Enums"]["i9_document_type"] | null
          employee_id: string
          employee_name: string | null
          id: string
          location_id: string
          metadata: Json | null
          performed_by: string
          performed_by_name: string | null
          request_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          document_type?: Database["public"]["Enums"]["i9_document_type"] | null
          employee_id: string
          employee_name?: string | null
          id?: string
          location_id: string
          metadata?: Json | null
          performed_by: string
          performed_by_name?: string | null
          request_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          document_type?: Database["public"]["Enums"]["i9_document_type"] | null
          employee_id?: string
          employee_name?: string | null
          id?: string
          location_id?: string
          metadata?: Json | null
          performed_by?: string
          performed_by_name?: string | null
          request_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "i9_audit_log_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "i9_audit_log_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "i9_audit_log_performed_by_fkey"
            columns: ["performed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "i9_audit_log_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "i9_document_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      i9_document_requests: {
        Row: {
          created_at: string
          document_types: Database["public"]["Enums"]["i9_document_type"][]
          employee_id: string
          expires_at: string | null
          id: string
          location_id: string
          notes: string | null
          requested_by: string
          status: Database["public"]["Enums"]["i9_request_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document_types: Database["public"]["Enums"]["i9_document_type"][]
          employee_id: string
          expires_at?: string | null
          id?: string
          location_id: string
          notes?: string | null
          requested_by: string
          status?: Database["public"]["Enums"]["i9_request_status"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          document_types?: Database["public"]["Enums"]["i9_document_type"][]
          employee_id?: string
          expires_at?: string | null
          id?: string
          location_id?: string
          notes?: string | null
          requested_by?: string
          status?: Database["public"]["Enums"]["i9_request_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "i9_document_requests_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "i9_document_requests_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "i9_document_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      i9_documents: {
        Row: {
          deleted_at: string | null
          document_type: Database["public"]["Enums"]["i9_document_type"]
          employee_id: string
          file_name: string
          id: string
          request_id: string
          retrieved_at: string | null
          retrieved_by: string | null
          storage_path: string
          uploaded_at: string
        }
        ComputedFields: never
        Insert: {
          deleted_at?: string | null
          document_type: Database["public"]["Enums"]["i9_document_type"]
          employee_id: string
          file_name: string
          id?: string
          request_id: string
          retrieved_at?: string | null
          retrieved_by?: string | null
          storage_path: string
          uploaded_at?: string
        }
        Update: {
          deleted_at?: string | null
          document_type?: Database["public"]["Enums"]["i9_document_type"]
          employee_id?: string
          file_name?: string
          id?: string
          request_id?: string
          retrieved_at?: string | null
          retrieved_by?: string | null
          storage_path?: string
          uploaded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "i9_documents_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "i9_documents_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "i9_document_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "i9_documents_retrieved_by_fkey"
            columns: ["retrieved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      intake_links: {
        Row: {
          company: string | null
          created_at: string | null
          org: string
          org_label: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          company?: string | null
          created_at?: string | null
          org: string
          org_label: string
          slug: string
        }
        Update: {
          company?: string | null
          created_at?: string | null
          org?: string
          org_label?: string
          slug?: string
        }
        Relationships: []
      }
      intake_submissions: {
        Row: {
          answers: NonNullable<Json>
          company: string | null
          created_at: string
          email_status: string | null
          id: string
          is_test: boolean
          name: string
          org: string
        }
        ComputedFields: never
        Insert: {
          answers: NonNullable<Json>
          company?: string | null
          created_at?: string
          email_status?: string | null
          id?: string
          is_test?: boolean
          name: string
          org: string
        }
        Update: {
          answers?: NonNullable<Json>
          company?: string | null
          created_at?: string
          email_status?: string | null
          id?: string
          is_test?: boolean
          name?: string
          org?: string
        }
        Relationships: [
          {
            foreignKeyName: "intake_submissions_org_fkey"
            columns: ["org"]
            isOneToOne: false
            referencedRelation: "intake_links"
            referencedColumns: ["org"]
          },
        ]
      }
      inventory_count_audit_log: {
        Row: {
          count_id: string | null
          details: Json | null
          id: string
          logged_at: string
          operation: string
          record_id: string | null
          table_name: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          count_id?: string | null
          details?: Json | null
          id?: string
          logged_at?: string
          operation: string
          record_id?: string | null
          table_name: string
          user_id?: string | null
        }
        Update: {
          count_id?: string | null
          details?: Json | null
          id?: string
          logged_at?: string
          operation?: string
          record_id?: string | null
          table_name?: string
          user_id?: string | null
        }
        Relationships: []
      }
      inventory_count_deliveries: {
        Row: {
          count_id: string
          created_at: string
          id: string
          order_id: string
          order_type: string
          reconciled: boolean
          reconciled_at: string | null
          reconciled_by: string | null
        }
        ComputedFields: never
        Insert: {
          count_id: string
          created_at?: string
          id?: string
          order_id: string
          order_type: string
          reconciled?: boolean
          reconciled_at?: string | null
          reconciled_by?: string | null
        }
        Update: {
          count_id?: string
          created_at?: string
          id?: string
          order_id?: string
          order_type?: string
          reconciled?: boolean
          reconciled_at?: string | null
          reconciled_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_count_deliveries_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_count_deliveries_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts_live"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_count_edits: {
        Row: {
          count_item_id: string
          edited_at: string
          edited_by: string | null
          id: string
          new_quantity: number
          pack_config_id: string | null
          previous_quantity: number
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          count_item_id: string
          edited_at?: string
          edited_by?: string | null
          id?: string
          new_quantity: number
          pack_config_id?: string | null
          previous_quantity: number
          reason?: string | null
        }
        Update: {
          count_item_id?: string
          edited_at?: string
          edited_by?: string | null
          id?: string
          new_quantity?: number
          pack_config_id?: string | null
          previous_quantity?: number
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_count_edits_count_item_id_fkey"
            columns: ["count_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_count_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_count_edits_edited_by_fkey"
            columns: ["edited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_count_input_log: {
        Row: {
          computed_quantity: number | null
          count_id: string
          created_at: string
          entered_cases: number | null
          entered_units: number | null
          event_type: string
          id: string
          item_id: string
          item_name: string | null
          location_id: string
          pack_quantity: number | null
          pan_inputs: Json | null
          pan_sizes: Json | null
          storage_location_id: string | null
          storage_location_name: string | null
          user_email: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          computed_quantity?: number | null
          count_id: string
          created_at?: string
          entered_cases?: number | null
          entered_units?: number | null
          event_type?: string
          id?: string
          item_id: string
          item_name?: string | null
          location_id: string
          pack_quantity?: number | null
          pan_inputs?: Json | null
          pan_sizes?: Json | null
          storage_location_id?: string | null
          storage_location_name?: string | null
          user_email?: string | null
          user_id?: string | null
        }
        Update: {
          computed_quantity?: number | null
          count_id?: string
          created_at?: string
          entered_cases?: number | null
          entered_units?: number | null
          event_type?: string
          id?: string
          item_id?: string
          item_name?: string | null
          location_id?: string
          pack_quantity?: number | null
          pan_inputs?: Json | null
          pan_sizes?: Json | null
          storage_location_id?: string | null
          storage_location_name?: string | null
          user_email?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      inventory_count_item_legs: {
        Row: {
          common_unit_at_count: string | null
          cost_at_count: number | null
          count_item_id: string
          created_at: string
          entered_cases: number | null
          entered_inner_packs: number | null
          entered_units: number | null
          id: string
          inner_pack_quantity_at_count: number | null
          is_default: boolean
          pack_config_id: string
          pack_quantity_at_count: number | null
          quantity_common: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          common_unit_at_count?: string | null
          cost_at_count?: number | null
          count_item_id: string
          created_at?: string
          entered_cases?: number | null
          entered_inner_packs?: number | null
          entered_units?: number | null
          id?: string
          inner_pack_quantity_at_count?: number | null
          is_default?: boolean
          pack_config_id: string
          pack_quantity_at_count?: number | null
          quantity_common?: number | null
          updated_at?: string
        }
        Update: {
          common_unit_at_count?: string | null
          cost_at_count?: number | null
          count_item_id?: string
          created_at?: string
          entered_cases?: number | null
          entered_inner_packs?: number | null
          entered_units?: number | null
          id?: string
          inner_pack_quantity_at_count?: number | null
          is_default?: boolean
          pack_config_id?: string
          pack_quantity_at_count?: number | null
          quantity_common?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_count_item_legs_count_item_id_fkey"
            columns: ["count_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_count_items"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_count_items: {
        Row: {
          cost_at_count: number | null
          count_id: string | null
          counted_at: string
          entered_cases: number | null
          entered_inner_packs: number | null
          entered_units: number | null
          id: string
          inner_pack_quantity_at_count: number | null
          item_id: string | null
          item_name_at_count: string | null
          pack_quantity_at_count: number | null
          pan_inputs: Json | null
          pan_sizes_at_count: Json | null
          quantity: number
          quantity_rollup_blocked: boolean | null
          storage_location_id: string | null
          theoretical_quantity: number | null
          unit_at_count: string | null
          variance: number | null
          variance_cost: number | null
        }
        ComputedFields: never
        Insert: {
          cost_at_count?: number | null
          count_id?: string | null
          counted_at?: string
          entered_cases?: number | null
          entered_inner_packs?: number | null
          entered_units?: number | null
          id?: string
          inner_pack_quantity_at_count?: number | null
          item_id?: string | null
          item_name_at_count?: string | null
          pack_quantity_at_count?: number | null
          pan_inputs?: Json | null
          pan_sizes_at_count?: Json | null
          quantity?: number
          quantity_rollup_blocked?: boolean | null
          storage_location_id?: string | null
          theoretical_quantity?: number | null
          unit_at_count?: string | null
          variance?: number | null
          variance_cost?: number | null
        }
        Update: {
          cost_at_count?: number | null
          count_id?: string | null
          counted_at?: string
          entered_cases?: number | null
          entered_inner_packs?: number | null
          entered_units?: number | null
          id?: string
          inner_pack_quantity_at_count?: number | null
          item_id?: string | null
          item_name_at_count?: string | null
          pack_quantity_at_count?: number | null
          pan_inputs?: Json | null
          pan_sizes_at_count?: Json | null
          quantity?: number
          quantity_rollup_blocked?: boolean | null
          storage_location_id?: string | null
          theoretical_quantity?: number | null
          unit_at_count?: string | null
          variance?: number | null
          variance_cost?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_count_items_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_count_items_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts_live"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_count_items_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_count_items_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "inventory_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_counts: {
        Row: {
          cloned_at: string | null
          cloned_from_count_id: string | null
          cloned_from_location_id: string | null
          completed_at: string | null
          count_date: string
          counted_at: string | null
          counted_by: string | null
          created_at: string
          duration_seconds: number | null
          id: string
          is_late_close: boolean
          is_sandbox: boolean
          late_close_notes: string | null
          location_id: string | null
          locked_at: string | null
          locked_by: string | null
          notes: string | null
          period_end_date: string | null
          period_type: string | null
          sales_end_override: string | null
          sales_start_override: string | null
          sandbox_owner: string | null
          started_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          cloned_at?: string | null
          cloned_from_count_id?: string | null
          cloned_from_location_id?: string | null
          completed_at?: string | null
          count_date?: string
          counted_at?: string | null
          counted_by?: string | null
          created_at?: string
          duration_seconds?: number | null
          id?: string
          is_late_close?: boolean
          is_sandbox?: boolean
          late_close_notes?: string | null
          location_id?: string | null
          locked_at?: string | null
          locked_by?: string | null
          notes?: string | null
          period_end_date?: string | null
          period_type?: string | null
          sales_end_override?: string | null
          sales_start_override?: string | null
          sandbox_owner?: string | null
          started_at?: string
          status?: string
        }
        Update: {
          cloned_at?: string | null
          cloned_from_count_id?: string | null
          cloned_from_location_id?: string | null
          completed_at?: string | null
          count_date?: string
          counted_at?: string | null
          counted_by?: string | null
          created_at?: string
          duration_seconds?: number | null
          id?: string
          is_late_close?: boolean
          is_sandbox?: boolean
          late_close_notes?: string | null
          location_id?: string | null
          locked_at?: string | null
          locked_by?: string | null
          notes?: string | null
          period_end_date?: string | null
          period_type?: string | null
          sales_end_override?: string | null
          sales_start_override?: string | null
          sandbox_owner?: string | null
          started_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_counts_counted_by_fkey"
            columns: ["counted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_counts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_deploy_runs: {
        Row: {
          brand_id: string | null
          completed_at: string | null
          error: string | null
          id: string
          location_id: string
          phase_1_result: Json | null
          phase_2_result: Json | null
          recipe_integrity_result: Json | null
          source: string
          started_at: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          completed_at?: string | null
          error?: string | null
          id?: string
          location_id: string
          phase_1_result?: Json | null
          phase_2_result?: Json | null
          recipe_integrity_result?: Json | null
          source?: string
          started_at?: string
        }
        Update: {
          brand_id?: string | null
          completed_at?: string | null
          error?: string | null
          id?: string
          location_id?: string
          phase_1_result?: Json | null
          phase_2_result?: Json | null
          recipe_integrity_result?: Json | null
          source?: string
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_deploy_runs_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_deploy_runs_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_item_locations: {
        Row: {
          count_by: string
          created_at: string
          display_order: number | null
          id: string
          item_id: string
          pack_quantity_override: number | null
          pan_enabled_keys: string[] | null
          storage_location_id: string
        }
        ComputedFields: never
        Insert: {
          count_by?: string
          created_at?: string
          display_order?: number | null
          id?: string
          item_id: string
          pack_quantity_override?: number | null
          pan_enabled_keys?: string[] | null
          storage_location_id: string
        }
        Update: {
          count_by?: string
          created_at?: string
          display_order?: number | null
          id?: string
          item_id?: string
          pack_quantity_override?: number | null
          pan_enabled_keys?: string[] | null
          storage_location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_item_locations_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_item_locations_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "inventory_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_items: {
        Row: {
          attention_acknowledged: boolean
          available_since: string | null
          blended_price: number | null
          brand: string | null
          brand_archived_at: string | null
          brand_item_id: string | null
          category: string | null
          cost_computed_at: string | null
          cost_per_unit: number | null
          cost_status: string | null
          cost_zeroed_at: string | null
          cost_zeroed_by: string | null
          count_unit: string | null
          count_units_per_case: number | null
          countable: boolean
          created_at: string
          days_not_seen: number
          deactivated_by: string | null
          deactivated_reason: string | null
          discontinued_at: string | null
          display_order: number | null
          id: string
          image_url: string | null
          inner_pack_label: string | null
          inner_pack_quantity: number | null
          is_active: boolean | null
          is_daily_tracked: boolean
          is_recipe: boolean
          item_number: string | null
          last_ordered_at: string | null
          last_seen_on_bid_list: string | null
          last_seen_on_bid_list_vendor: string | null
          last_synced_at: string | null
          linked_item_id: string | null
          location_id: string | null
          manually_activated: boolean
          name: string
          pa_item_id: string | null
          pack_quantity: number | null
          pack_quantity_override: number | null
          pack_size: string | null
          pan_sizes: Json | null
          par_level: number | null
          price_source: string | null
          price_source_date: string | null
          price_source_ref: string | null
          qubeyond_item_id: string | null
          recipe_yield_qty: number | null
          recipe_yield_unit: string | null
          remap_status: string | null
          ship_in_only: boolean
          source: string | null
          storage_location_id: string | null
          unit: string
          unpriced_since: string | null
          updated_at: string
          user_hidden: boolean
          vendor_source: string | null
        }
        ComputedFields: never
        Insert: {
          attention_acknowledged?: boolean
          available_since?: string | null
          blended_price?: number | null
          brand?: string | null
          brand_archived_at?: string | null
          brand_item_id?: string | null
          category?: string | null
          cost_computed_at?: string | null
          cost_per_unit?: number | null
          cost_status?: string | null
          cost_zeroed_at?: string | null
          cost_zeroed_by?: string | null
          count_unit?: string | null
          count_units_per_case?: number | null
          countable?: boolean
          created_at?: string
          days_not_seen?: number
          deactivated_by?: string | null
          deactivated_reason?: string | null
          discontinued_at?: string | null
          display_order?: number | null
          id?: string
          image_url?: string | null
          inner_pack_label?: string | null
          inner_pack_quantity?: number | null
          is_active?: boolean | null
          is_daily_tracked?: boolean
          is_recipe?: boolean
          item_number?: string | null
          last_ordered_at?: string | null
          last_seen_on_bid_list?: string | null
          last_seen_on_bid_list_vendor?: string | null
          last_synced_at?: string | null
          linked_item_id?: string | null
          location_id?: string | null
          manually_activated?: boolean
          name: string
          pa_item_id?: string | null
          pack_quantity?: number | null
          pack_quantity_override?: number | null
          pack_size?: string | null
          pan_sizes?: Json | null
          par_level?: number | null
          price_source?: string | null
          price_source_date?: string | null
          price_source_ref?: string | null
          qubeyond_item_id?: string | null
          recipe_yield_qty?: number | null
          recipe_yield_unit?: string | null
          remap_status?: string | null
          ship_in_only?: boolean
          source?: string | null
          storage_location_id?: string | null
          unit?: string
          unpriced_since?: string | null
          updated_at?: string
          user_hidden?: boolean
          vendor_source?: string | null
        }
        Update: {
          attention_acknowledged?: boolean
          available_since?: string | null
          blended_price?: number | null
          brand?: string | null
          brand_archived_at?: string | null
          brand_item_id?: string | null
          category?: string | null
          cost_computed_at?: string | null
          cost_per_unit?: number | null
          cost_status?: string | null
          cost_zeroed_at?: string | null
          cost_zeroed_by?: string | null
          count_unit?: string | null
          count_units_per_case?: number | null
          countable?: boolean
          created_at?: string
          days_not_seen?: number
          deactivated_by?: string | null
          deactivated_reason?: string | null
          discontinued_at?: string | null
          display_order?: number | null
          id?: string
          image_url?: string | null
          inner_pack_label?: string | null
          inner_pack_quantity?: number | null
          is_active?: boolean | null
          is_daily_tracked?: boolean
          is_recipe?: boolean
          item_number?: string | null
          last_ordered_at?: string | null
          last_seen_on_bid_list?: string | null
          last_seen_on_bid_list_vendor?: string | null
          last_synced_at?: string | null
          linked_item_id?: string | null
          location_id?: string | null
          manually_activated?: boolean
          name?: string
          pa_item_id?: string | null
          pack_quantity?: number | null
          pack_quantity_override?: number | null
          pack_size?: string | null
          pan_sizes?: Json | null
          par_level?: number | null
          price_source?: string | null
          price_source_date?: string | null
          price_source_ref?: string | null
          qubeyond_item_id?: string | null
          recipe_yield_qty?: number | null
          recipe_yield_unit?: string | null
          remap_status?: string | null
          ship_in_only?: boolean
          source?: string | null
          storage_location_id?: string | null
          unit?: string
          unpriced_since?: string | null
          updated_at?: string
          user_hidden?: boolean
          vendor_source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_items_brand_item_id_fkey"
            columns: ["brand_item_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_linked_item_id_fkey"
            columns: ["linked_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "inventory_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_locations: {
        Row: {
          created_at: string
          display_order: number | null
          id: string
          location_id: string | null
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number | null
          id?: string
          location_id?: string | null
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_order?: number | null
          id?: string
          location_id?: string | null
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_locations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_order_assignments: {
        Row: {
          assignment_mode: string
          count_id: string
          created_at: string
          created_by: string | null
          id: string
          location_id: string
          period_type: string
          source_row_id: string
          source_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assignment_mode?: string
          count_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          location_id: string
          period_type: string
          source_row_id: string
          source_type: string
          updated_at?: string
        }
        Update: {
          assignment_mode?: string
          count_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          location_id?: string
          period_type?: string
          source_row_id?: string
          source_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_order_assignments_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_order_assignments_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts_live"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_order_assignments_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_order_exclusions: {
        Row: {
          count_id: string
          created_at: string
          created_by: string | null
          id: string
          location_id: string
          period_type: string
          source_row_id: string
          source_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          count_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          location_id: string
          period_type: string
          source_row_id: string
          source_type: string
          updated_at?: string
        }
        Update: {
          count_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          location_id?: string
          period_type?: string
          source_row_id?: string
          source_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_order_exclusions_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_order_exclusions_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts_live"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_order_exclusions_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_product_groups: {
        Row: {
          blueprint_id: string | null
          brand_id: string | null
          created_at: string
          description: string | null
          display_order: number | null
          id: string
          is_active: boolean | null
          location_id: string | null
          mapping_type: string
          name: string
          pos_categories: string[] | null
          pos_items: string[] | null
          reconciliation_group: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          blueprint_id?: string | null
          brand_id?: string | null
          created_at?: string
          description?: string | null
          display_order?: number | null
          id?: string
          is_active?: boolean | null
          location_id?: string | null
          mapping_type?: string
          name: string
          pos_categories?: string[] | null
          pos_items?: string[] | null
          reconciliation_group?: string | null
          updated_at?: string
        }
        Update: {
          blueprint_id?: string | null
          brand_id?: string | null
          created_at?: string
          description?: string | null
          display_order?: number | null
          id?: string
          is_active?: boolean | null
          location_id?: string | null
          mapping_type?: string
          name?: string
          pos_categories?: string[] | null
          pos_items?: string[] | null
          reconciliation_group?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_product_groups_blueprint_id_fkey"
            columns: ["blueprint_id"]
            isOneToOne: false
            referencedRelation: "recipe_blueprints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_product_groups_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_product_groups_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_recipe_ingredients: {
        Row: {
          created_at: string
          id: string
          ingredient_item_id: string
          quantity: number
          recipe_item_id: string
          unit: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          ingredient_item_id: string
          quantity: number
          recipe_item_id: string
          unit?: string
        }
        Update: {
          created_at?: string
          id?: string
          ingredient_item_id?: string
          quantity?: number
          recipe_item_id?: string
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_recipe_ingredients_ingredient_item_id_fkey"
            columns: ["ingredient_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_recipe_ingredients_recipe_item_id_fkey"
            columns: ["recipe_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_schedule_settings: {
        Row: {
          created_at: string
          day_of_month: number | null
          day_of_week: number | null
          frequency: string
          id: string
          is_active: boolean
          location_id: string
          month_of_year: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day_of_month?: number | null
          day_of_week?: number | null
          frequency?: string
          id?: string
          is_active?: boolean
          location_id: string
          month_of_year?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          day_of_month?: number | null
          day_of_week?: number | null
          frequency?: string
          id?: string
          is_active?: boolean
          location_id?: string
          month_of_year?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_schedule_settings_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_sync_logs: {
        Row: {
          completed_at: string | null
          errors: string[] | null
          id: string
          items_synced: number | null
          location_id: string
          metadata: Json | null
          orders_processed: number | null
          started_at: string
          status: string
          sync_source: string
          sync_type: string
          triggered_by: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          errors?: string[] | null
          id?: string
          items_synced?: number | null
          location_id: string
          metadata?: Json | null
          orders_processed?: number | null
          started_at?: string
          status?: string
          sync_source: string
          sync_type?: string
          triggered_by?: string | null
        }
        Update: {
          completed_at?: string | null
          errors?: string[] | null
          id?: string
          items_synced?: number | null
          location_id?: string
          metadata?: Json | null
          orders_processed?: number | null
          started_at?: string
          status?: string
          sync_source?: string
          sync_type?: string
          triggered_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_sync_logs_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_sync_logs_triggered_by_fkey"
            columns: ["triggered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_transfer_items: {
        Row: {
          cost_per_unit: number | null
          created_at: string
          id: string
          item_id: string
          quantity: number
          transfer_id: string
          unit_type: string
        }
        ComputedFields: never
        Insert: {
          cost_per_unit?: number | null
          created_at?: string
          id?: string
          item_id: string
          quantity?: number
          transfer_id: string
          unit_type?: string
        }
        Update: {
          cost_per_unit?: number | null
          created_at?: string
          id?: string
          item_id?: string
          quantity?: number
          transfer_id?: string
          unit_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_transfer_items_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfer_items_transfer_id_fkey"
            columns: ["transfer_id"]
            isOneToOne: false
            referencedRelation: "inventory_transfers"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_transfers: {
        Row: {
          created_at: string
          from_location_id: string
          id: string
          notes: string | null
          period_end_date: string | null
          received_at: string | null
          received_by: string | null
          status: string
          to_location_id: string
          transfer_date: string
          transferred_by: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          from_location_id: string
          id?: string
          notes?: string | null
          period_end_date?: string | null
          received_at?: string | null
          received_by?: string | null
          status?: string
          to_location_id: string
          transfer_date?: string
          transferred_by: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          from_location_id?: string
          id?: string
          notes?: string | null
          period_end_date?: string | null
          received_at?: string | null
          received_by?: string | null
          status?: string
          to_location_id?: string
          transfer_date?: string
          transferred_by?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_transfers_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfers_received_by_fkey"
            columns: ["received_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfers_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transfers_transferred_by_fkey"
            columns: ["transferred_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_usage_rates: {
        Row: {
          calculated_from_period_end: string | null
          calculated_from_period_start: string | null
          created_at: string
          id: string
          inventory_item_id: string
          last_calculated_at: string | null
          location_id: string
          manual_override: boolean | null
          product_group_id: string
          rate_unit: string | null
          updated_at: string
          usage_rate: number | null
        }
        ComputedFields: never
        Insert: {
          calculated_from_period_end?: string | null
          calculated_from_period_start?: string | null
          created_at?: string
          id?: string
          inventory_item_id: string
          last_calculated_at?: string | null
          location_id: string
          manual_override?: boolean | null
          product_group_id: string
          rate_unit?: string | null
          updated_at?: string
          usage_rate?: number | null
        }
        Update: {
          calculated_from_period_end?: string | null
          calculated_from_period_start?: string | null
          created_at?: string
          id?: string
          inventory_item_id?: string
          last_calculated_at?: string | null
          location_id?: string
          manual_override?: boolean | null
          product_group_id?: string
          rate_unit?: string | null
          updated_at?: string
          usage_rate?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_usage_rates_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_usage_rates_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_usage_rates_product_group_id_fkey"
            columns: ["product_group_id"]
            isOneToOne: false
            referencedRelation: "inventory_product_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_waste_logs: {
        Row: {
          created_at: string
          estimated_cost: number | null
          id: string
          item_id: string
          location_id: string
          logged_by: string | null
          photo_url: string | null
          quantity: number
          reason: string
          unit: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          estimated_cost?: number | null
          id?: string
          item_id: string
          location_id: string
          logged_by?: string | null
          photo_url?: string | null
          quantity: number
          reason: string
          unit: string
        }
        Update: {
          created_at?: string
          estimated_cost?: number | null
          id?: string
          item_id?: string
          location_id?: string
          logged_by?: string | null
          photo_url?: string | null
          quantity?: number
          reason?: string
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_waste_logs_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_waste_logs_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      invite_requests: {
        Row: {
          actor_id: string | null
          created_at: string
          from_email: string | null
          id: string
          kind: string
          request_id: string
          to_email: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          from_email?: string | null
          id?: string
          kind: string
          request_id: string
          to_email?: string | null
          user_id: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          from_email?: string | null
          id?: string
          kind?: string
          request_id?: string
          to_email?: string | null
          user_id?: string
        }
        Relationships: []
      }
      item_conversions: {
        Row: {
          brand_id: string
          brand_template_id: string
          canonical_qty_per_inner: number
          canonical_unit: string
          created_at: string
          effective_from: string
          effective_to: string | null
          has_inner: boolean
          id: string
          inner_qty: number | null
          inner_unit: string | null
          outer_qty: number
          outer_unit: string
          source: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          brand_template_id: string
          canonical_qty_per_inner: number
          canonical_unit: string
          created_at?: string
          effective_from?: string
          effective_to?: string | null
          has_inner?: boolean
          id?: string
          inner_qty?: number | null
          inner_unit?: string | null
          outer_qty: number
          outer_unit: string
          source?: string
          updated_at?: string
          version?: number
        }
        Update: {
          brand_id?: string
          brand_template_id?: string
          canonical_qty_per_inner?: number
          canonical_unit?: string
          created_at?: string
          effective_from?: string
          effective_to?: string | null
          has_inner?: boolean
          id?: string
          inner_qty?: number | null
          inner_unit?: string | null
          outer_qty?: number
          outer_unit?: string
          source?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "item_conversions_brand_template_id_fkey"
            columns: ["brand_template_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      item_usage_periods: {
        Row: {
          created_at: string
          days_in_period: number
          excluded_at: string | null
          excluded_by: string | null
          exclusion_reason: string | null
          id: string
          is_excluded: boolean
          item_id: string
          location_id: string
          net_sales: number | null
          period_end_date: string
          period_start_date: string
          qty_end: number
          qty_received: number
          qty_start: number
          receipt_date_source: string | null
          updated_at: string
          usage: number
          usage_per_dollar: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          days_in_period: number
          excluded_at?: string | null
          excluded_by?: string | null
          exclusion_reason?: string | null
          id?: string
          is_excluded?: boolean
          item_id: string
          location_id: string
          net_sales?: number | null
          period_end_date: string
          period_start_date: string
          qty_end: number
          qty_received?: number
          qty_start: number
          receipt_date_source?: string | null
          updated_at?: string
          usage: number
          usage_per_dollar?: number | null
        }
        Update: {
          created_at?: string
          days_in_period?: number
          excluded_at?: string | null
          excluded_by?: string | null
          exclusion_reason?: string | null
          id?: string
          is_excluded?: boolean
          item_id?: string
          location_id?: string
          net_sales?: number | null
          period_end_date?: string
          period_start_date?: string
          qty_end?: number
          qty_received?: number
          qty_start?: number
          receipt_date_source?: string | null
          updated_at?: string
          usage?: number
          usage_per_dollar?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "item_usage_periods_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "lite_inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_usage_periods_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      item_usage_rates: {
        Row: {
          alpha: number
          created_at: string
          item_id: string
          last_fitted_at: string | null
          location_id: string
          periods_used: number
          r2_usage_vs_sales: number | null
          residual_stddev: number | null
          updated_at: string
          weekly_usage_level: number | null
        }
        ComputedFields: never
        Insert: {
          alpha?: number
          created_at?: string
          item_id: string
          last_fitted_at?: string | null
          location_id: string
          periods_used?: number
          r2_usage_vs_sales?: number | null
          residual_stddev?: number | null
          updated_at?: string
          weekly_usage_level?: number | null
        }
        Update: {
          alpha?: number
          created_at?: string
          item_id?: string
          last_fitted_at?: string | null
          location_id?: string
          periods_used?: number
          r2_usage_vs_sales?: number | null
          residual_stddev?: number | null
          updated_at?: string
          weekly_usage_level?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "item_usage_rates_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: true
            referencedRelation: "lite_inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_usage_rates_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      job_application_references: {
        Row: {
          application_id: string
          created_at: string
          display_order: number
          email: string | null
          id: string
          name: string
          phone: string | null
          relationship: string | null
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          display_order?: number
          email?: string | null
          id?: string
          name: string
          phone?: string | null
          relationship?: string | null
        }
        Update: {
          application_id?: string
          created_at?: string
          display_order?: number
          email?: string | null
          id?: string
          name?: string
          phone?: string | null
          relationship?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_application_references_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "job_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      job_application_template_questions: {
        Row: {
          created_at: string
          display_order: number
          id: string
          is_required: boolean
          options: Json | null
          question: string
          question_type: string
          template_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          id?: string
          is_required?: boolean
          options?: Json | null
          question: string
          question_type?: string
          template_id: string
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          is_required?: boolean
          options?: Json | null
          question?: string
          question_type?: string
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_application_template_questions_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "job_application_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      job_application_templates: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean
          name: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_application_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_application_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      job_application_work_history: {
        Row: {
          application_id: string
          created_at: string
          display_order: number
          employer_name: string
          end_date: string | null
          id: string
          is_current: boolean | null
          job_title: string | null
          reason_for_leaving: string | null
          start_date: string | null
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          display_order?: number
          employer_name: string
          end_date?: string | null
          id?: string
          is_current?: boolean | null
          job_title?: string | null
          reason_for_leaving?: string | null
          start_date?: string | null
        }
        Update: {
          application_id?: string
          created_at?: string
          display_order?: number
          employer_name?: string
          end_date?: string | null
          id?: string
          is_current?: boolean | null
          job_title?: string | null
          reason_for_leaving?: string | null
          start_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_application_work_history_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "job_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      job_applications: {
        Row: {
          ai_analyzed_at: string | null
          ai_match: boolean | null
          ai_match_reason: string | null
          availability: NonNullable<Json>
          custom_responses: Json | null
          email: string
          full_name: string
          id: string
          internal_notes: string | null
          interview_date: string | null
          interview_meeting_url: string | null
          interview_modality: string | null
          interview_status: string | null
          interview_time: string | null
          job_listing_id: string | null
          location_id: string | null
          organization_id: string
          phone: string | null
          rejection_email_sent_at: string | null
          rejection_template_id: string | null
          resume_url: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          source: string | null
          status: Database["public"]["Enums"]["application_status"]
          submitted_at: string
          template_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_analyzed_at?: string | null
          ai_match?: boolean | null
          ai_match_reason?: string | null
          availability?: NonNullable<Json>
          custom_responses?: Json | null
          email: string
          full_name: string
          id?: string
          internal_notes?: string | null
          interview_date?: string | null
          interview_meeting_url?: string | null
          interview_modality?: string | null
          interview_status?: string | null
          interview_time?: string | null
          job_listing_id?: string | null
          location_id?: string | null
          organization_id: string
          phone?: string | null
          rejection_email_sent_at?: string | null
          rejection_template_id?: string | null
          resume_url?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          source?: string | null
          status?: Database["public"]["Enums"]["application_status"]
          submitted_at?: string
          template_id: string
          updated_at?: string
        }
        Update: {
          ai_analyzed_at?: string | null
          ai_match?: boolean | null
          ai_match_reason?: string | null
          availability?: NonNullable<Json>
          custom_responses?: Json | null
          email?: string
          full_name?: string
          id?: string
          internal_notes?: string | null
          interview_date?: string | null
          interview_meeting_url?: string | null
          interview_modality?: string | null
          interview_status?: string | null
          interview_time?: string | null
          job_listing_id?: string | null
          location_id?: string | null
          organization_id?: string
          phone?: string | null
          rejection_email_sent_at?: string | null
          rejection_template_id?: string | null
          resume_url?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          source?: string | null
          status?: Database["public"]["Enums"]["application_status"]
          submitted_at?: string
          template_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_applications_job_listing_id_fkey"
            columns: ["job_listing_id"]
            isOneToOne: false
            referencedRelation: "job_listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_applications_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_applications_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_applications_rejection_template_id_fkey"
            columns: ["rejection_template_id"]
            isOneToOne: false
            referencedRelation: "rejection_email_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_applications_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_applications_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "job_application_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      job_listings: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          employment_type: string
          expires_at: string | null
          id: string
          location_id: string | null
          organization_id: string
          pay_max: number | null
          pay_min: number | null
          pay_type: string
          posted_at: string | null
          slug: string
          status: string
          syndication_enabled: boolean
          template_id: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          employment_type?: string
          expires_at?: string | null
          id?: string
          location_id?: string | null
          organization_id: string
          pay_max?: number | null
          pay_min?: number | null
          pay_type?: string
          posted_at?: string | null
          slug: string
          status?: string
          syndication_enabled?: boolean
          template_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          employment_type?: string
          expires_at?: string | null
          id?: string
          location_id?: string | null
          organization_id?: string
          pay_max?: number | null
          pay_min?: number | null
          pay_type?: string
          posted_at?: string | null
          slug?: string
          status?: string
          syndication_enabled?: boolean
          template_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_listings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_listings_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_listings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_listings_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "job_application_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      job_syndication_logs: {
        Row: {
          board_name: string
          created_at: string
          error_message: string | null
          feed_url: string | null
          id: string
          job_listing_id: string
          last_crawled_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          board_name: string
          created_at?: string
          error_message?: string | null
          feed_url?: string | null
          id?: string
          job_listing_id: string
          last_crawled_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          board_name?: string
          created_at?: string
          error_message?: string | null
          feed_url?: string | null
          id?: string
          job_listing_id?: string
          last_crawled_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_syndication_logs_job_listing_id_fkey"
            columns: ["job_listing_id"]
            isOneToOne: false
            referencedRelation: "job_listings"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_article_categories: {
        Row: {
          article_id: string
          category_id: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          category_id: string
        }
        Update: {
          article_id?: string
          category_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "kb_article_categories_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "kb_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_article_categories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "kb_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_article_tags: {
        Row: {
          article_id: string
          tag_id: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          tag_id: string
        }
        Update: {
          article_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "kb_article_tags_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "kb_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_article_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "kb_tags"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_articles: {
        Row: {
          body: string
          created_at: string | null
          created_by: string | null
          id: string
          search_vector: unknown
          slug: string
          status: string
          tags_text: string
          title: string
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          search_vector?: never
          slug: string
          status?: string
          tags_text?: string
          title: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          body?: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          search_vector?: never
          slug?: string
          status?: string
          tags_text?: string
          title?: string
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: []
      }
      kb_categories: {
        Row: {
          app_section: string | null
          created_at: string | null
          id: string
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          app_section?: string | null
          created_at?: string | null
          id?: string
          name: string
          sort_order: number
        }
        Update: {
          app_section?: string | null
          created_at?: string | null
          id?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      kb_editors: {
        Row: {
          created_at: string
          enabled: boolean
          note: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          note?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          note?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "kb_editors_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_tags: {
        Row: {
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: string
        }
        Update: {
          id?: string
          name?: string
        }
        Relationships: []
      }
      kds_cache: {
        Row: {
          avg_ticket_time: number | null
          created_at: string
          fetched_at: string
          id: string
          location_id: string
          metric_date: string
          orders_fast: number | null
          orders_medium: number | null
          orders_slow: number | null
          orders_total: number | null
        }
        ComputedFields: never
        Insert: {
          avg_ticket_time?: number | null
          created_at?: string
          fetched_at?: string
          id?: string
          location_id: string
          metric_date: string
          orders_fast?: number | null
          orders_medium?: number | null
          orders_slow?: number | null
          orders_total?: number | null
        }
        Update: {
          avg_ticket_time?: number | null
          created_at?: string
          fetched_at?: string
          id?: string
          location_id?: string
          metric_date?: string
          orders_fast?: number | null
          orders_medium?: number | null
          orders_slow?: number | null
          orders_total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "kds_cache_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      kds_orders: {
        Row: {
          bumped_at: string | null
          bumped_by: string | null
          channel: string | null
          check_number: string
          cleared_at: string | null
          cleared_by: string | null
          created_at: string
          customer_name: string | null
          employee: string | null
          external_order_id: string | null
          gross_sales: number | null
          id: string
          is_paid: boolean
          items: Json | null
          opened_at: string
          order_type: string | null
          promised_time: string | null
          status: string
          store_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bumped_at?: string | null
          bumped_by?: string | null
          channel?: string | null
          check_number: string
          cleared_at?: string | null
          cleared_by?: string | null
          created_at?: string
          customer_name?: string | null
          employee?: string | null
          external_order_id?: string | null
          gross_sales?: number | null
          id?: string
          is_paid?: boolean
          items?: Json | null
          opened_at?: string
          order_type?: string | null
          promised_time?: string | null
          status?: string
          store_id: string
          updated_at?: string
        }
        Update: {
          bumped_at?: string | null
          bumped_by?: string | null
          channel?: string | null
          check_number?: string
          cleared_at?: string | null
          cleared_by?: string | null
          created_at?: string
          customer_name?: string | null
          employee?: string | null
          external_order_id?: string | null
          gross_sales?: number | null
          id?: string
          is_paid?: boolean
          items?: Json | null
          opened_at?: string
          order_type?: string | null
          promised_time?: string | null
          status?: string
          store_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      kds_stream_events: {
        Row: {
          created_at: string
          event_type: string
          headers: string | null
          id: string
          payload: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_type?: string
          headers?: string | null
          id?: string
          payload: string
        }
        Update: {
          created_at?: string
          event_type?: string
          headers?: string | null
          id?: string
          payload?: string
        }
        Relationships: []
      }
      labor_cache: {
        Row: {
          created_at: string
          double_time_hours: number | null
          employee_breakdown: Json | null
          fetched_at: string
          hourly_breakdown: Json | null
          id: string
          is_stale: boolean | null
          labor_cost: number | null
          labor_date: string
          labor_hours: number | null
          last_validated_at: string | null
          location_id: string
          overtime_hours: number | null
          regular_hours: number | null
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          double_time_hours?: number | null
          employee_breakdown?: Json | null
          fetched_at?: string
          hourly_breakdown?: Json | null
          id?: string
          is_stale?: boolean | null
          labor_cost?: number | null
          labor_date: string
          labor_hours?: number | null
          last_validated_at?: string | null
          location_id: string
          overtime_hours?: number | null
          regular_hours?: number | null
          source: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          double_time_hours?: number | null
          employee_breakdown?: Json | null
          fetched_at?: string
          hourly_breakdown?: Json | null
          id?: string
          is_stale?: boolean | null
          labor_cost?: number | null
          labor_date?: string
          labor_hours?: number | null
          last_validated_at?: string | null
          location_id?: string
          overtime_hours?: number | null
          regular_hours?: number | null
          source?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "labor_cache_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      labor_close_habits: {
        Row: {
          avg_minutes: number
          computed_at: string
          key: string
          location_id: string
          n: number
          scope: string
          trust: number
        }
        ComputedFields: never
        Insert: {
          avg_minutes: number
          computed_at?: string
          key: string
          location_id: string
          n: number
          scope: string
          trust: number
        }
        Update: {
          avg_minutes?: number
          computed_at?: string
          key?: string
          location_id?: string
          n?: number
          scope?: string
          trust?: number
        }
        Relationships: []
      }
      labor_insights: {
        Row: {
          analysis: NonNullable<Json>
          created_at: string
          dismissed_by: string[] | null
          id: string
          insight_date: string
          location_id: string
        }
        ComputedFields: never
        Insert: {
          analysis?: NonNullable<Json>
          created_at?: string
          dismissed_by?: string[] | null
          id?: string
          insight_date: string
          location_id: string
        }
        Update: {
          analysis?: NonNullable<Json>
          created_at?: string
          dismissed_by?: string[] | null
          id?: string
          insight_date?: string
          location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "labor_insights_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      labor_ot_premium: {
        Row: {
          enabled: boolean
          id: boolean
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          id?: boolean
        }
        Update: {
          enabled?: boolean
          id?: boolean
        }
        Relationships: []
      }
      labor_pace_scorecard: {
        Row: {
          actual_pct: number | null
          business_date: string
          checkpoint: string
          closers: NonNullable<Json>
          filled_at: string | null
          final_labor_dollars: number | null
          final_sales: number | null
          location_id: string
          plain_dollars: number | null
          plain_miss: number | null
          plain_pct: number | null
          pos_miss: number | null
          pos_pct: number | null
          sales_pace_at_snapshot: number | null
          scheduled_dollars: number | null
          scheduled_miss: number | null
          scheduled_pct: number | null
          smart_close_enabled: boolean
          smart_close_minutes: number | null
          smart_dollars: number | null
          smart_miss: number | null
          smart_pct: number | null
          snapshot_at: string
        }
        ComputedFields: never
        Insert: {
          actual_pct?: number | null
          business_date: string
          checkpoint?: string
          closers?: NonNullable<Json>
          filled_at?: string | null
          final_labor_dollars?: number | null
          final_sales?: number | null
          location_id: string
          plain_dollars?: number | null
          plain_miss?: number | null
          plain_pct?: number | null
          pos_miss?: number | null
          pos_pct?: number | null
          sales_pace_at_snapshot?: number | null
          scheduled_dollars?: number | null
          scheduled_miss?: number | null
          scheduled_pct?: number | null
          smart_close_enabled: boolean
          smart_close_minutes?: number | null
          smart_dollars?: number | null
          smart_miss?: number | null
          smart_pct?: number | null
          snapshot_at: string
        }
        Update: {
          actual_pct?: number | null
          business_date?: string
          checkpoint?: string
          closers?: NonNullable<Json>
          filled_at?: string | null
          final_labor_dollars?: number | null
          final_sales?: number | null
          location_id?: string
          plain_dollars?: number | null
          plain_miss?: number | null
          plain_pct?: number | null
          pos_miss?: number | null
          pos_pct?: number | null
          sales_pace_at_snapshot?: number | null
          scheduled_dollars?: number | null
          scheduled_miss?: number | null
          scheduled_pct?: number | null
          smart_close_enabled?: boolean
          smart_close_minutes?: number | null
          smart_dollars?: number | null
          smart_miss?: number | null
          smart_pct?: number | null
          snapshot_at?: string
        }
        Relationships: []
      }
      labor_rule_presets: {
        Row: {
          created_at: string
          daily_double_time_threshold: number
          daily_overtime_threshold: number
          double_time_multiplier: number
          flag_rest_breaks: boolean
          id: string
          is_system: boolean
          long_break_grace_minutes: number
          long_shift_hours: number
          meal_break_duration: number | null
          meal_break_hours: number | null
          meal_break_paid: boolean
          meal_deadline_hours: number | null
          meal_rule_basis: string
          meal_waiver_max_hours: number | null
          min_hours_between_shifts: number | null
          minor_rules: Json | null
          overtime_multiplier: number
          preset_name: string
          reporting_time_enabled: boolean
          reporting_time_max_hours: number | null
          reporting_time_min_hours: number | null
          rest_break_duration: number | null
          rest_break_hours: number | null
          rest_break_paid: boolean
          second_meal_break_hours: number | null
          second_meal_waiver_max_hours: number | null
          split_shift_enabled: boolean
          split_shift_gap_minutes: number | null
          state_code: string
          updated_at: string
          weekly_overtime_threshold: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          daily_double_time_threshold?: number
          daily_overtime_threshold?: number
          double_time_multiplier?: number
          flag_rest_breaks?: boolean
          id?: string
          is_system?: boolean
          long_break_grace_minutes?: number
          long_shift_hours?: number
          meal_break_duration?: number | null
          meal_break_hours?: number | null
          meal_break_paid?: boolean
          meal_deadline_hours?: number | null
          meal_rule_basis?: string
          meal_waiver_max_hours?: number | null
          min_hours_between_shifts?: number | null
          minor_rules?: Json | null
          overtime_multiplier?: number
          preset_name: string
          reporting_time_enabled?: boolean
          reporting_time_max_hours?: number | null
          reporting_time_min_hours?: number | null
          rest_break_duration?: number | null
          rest_break_hours?: number | null
          rest_break_paid?: boolean
          second_meal_break_hours?: number | null
          second_meal_waiver_max_hours?: number | null
          split_shift_enabled?: boolean
          split_shift_gap_minutes?: number | null
          state_code: string
          updated_at?: string
          weekly_overtime_threshold?: number
        }
        Update: {
          created_at?: string
          daily_double_time_threshold?: number
          daily_overtime_threshold?: number
          double_time_multiplier?: number
          flag_rest_breaks?: boolean
          id?: string
          is_system?: boolean
          long_break_grace_minutes?: number
          long_shift_hours?: number
          meal_break_duration?: number | null
          meal_break_hours?: number | null
          meal_break_paid?: boolean
          meal_deadline_hours?: number | null
          meal_rule_basis?: string
          meal_waiver_max_hours?: number | null
          min_hours_between_shifts?: number | null
          minor_rules?: Json | null
          overtime_multiplier?: number
          preset_name?: string
          reporting_time_enabled?: boolean
          reporting_time_max_hours?: number | null
          reporting_time_min_hours?: number | null
          rest_break_duration?: number | null
          rest_break_hours?: number | null
          rest_break_paid?: boolean
          second_meal_break_hours?: number | null
          second_meal_waiver_max_hours?: number | null
          split_shift_enabled?: boolean
          split_shift_gap_minutes?: number | null
          state_code?: string
          updated_at?: string
          weekly_overtime_threshold?: number
        }
        Relationships: []
      }
      labor_rule_proposals: {
        Row: {
          applied_fields: string[] | null
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          diff: NonNullable<Json>
          error: string | null
          expires_at: string
          id: string
          kind: string
          location_id: string
          model: string | null
          notes: string | null
          sources: NonNullable<Json>
          state_code: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          applied_fields?: string[] | null
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          diff?: NonNullable<Json>
          error?: string | null
          expires_at?: string
          id?: string
          kind: string
          location_id: string
          model?: string | null
          notes?: string | null
          sources?: NonNullable<Json>
          state_code?: string | null
          status?: string
        }
        Update: {
          applied_fields?: string[] | null
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          diff?: NonNullable<Json>
          error?: string | null
          expires_at?: string
          id?: string
          kind?: string
          location_id?: string
          model?: string | null
          notes?: string | null
          sources?: NonNullable<Json>
          state_code?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "labor_rule_proposals_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      labor_rules: {
        Row: {
          allow_early_clock_in: boolean
          allow_unscheduled_clock_in: boolean
          auto_clock_out_after_close_min: number
          auto_punch_out_time: string | null
          created_at: string | null
          daily_double_time_threshold: number | null
          daily_ot_max_wage: number | null
          daily_ot_window: string
          daily_overtime_threshold: number | null
          double_time_multiplier: number | null
          duplicate_tap_minutes: number
          early_clock_in_minutes: number
          field_sources: NonNullable<Json>
          flag_rest_breaks: boolean
          id: string
          laws_checked_at: string | null
          location_id: string
          long_break_grace_minutes: number
          long_shift_hours: number
          max_open_shift_hours: number
          meal_break_duration: number | null
          meal_break_hours: number | null
          meal_break_paid: boolean
          meal_deadline_hours: number | null
          meal_rule_basis: string
          meal_rule_pay_from: string | null
          meal_waiver_max_hours: number | null
          min_hours_between_shifts: number | null
          minor_rules: Json | null
          overtime_multiplier: number | null
          pay_period_start_date: string | null
          pay_period_type: string
          reporting_time_enabled: boolean
          reporting_time_max_hours: number | null
          reporting_time_min_hours: number | null
          rest_break_duration: number | null
          rest_break_hours: number | null
          rest_break_paid: boolean
          rule_name: string
          rules_reviewed_at: string | null
          rules_reviewed_by: string | null
          second_meal_break_hours: number | null
          second_meal_waiver_max_hours: number | null
          seventh_day_rule: boolean
          six_hour_meal_waiver_flag: boolean
          split_shift_enabled: boolean
          split_shift_gap_minutes: number | null
          state_code: string | null
          unpaid_break_min_minutes: number
          updated_at: string | null
          weekly_overtime_threshold: number | null
          workweek_start_dow: number
          _labor_rules_validate: undefined | null
        }
        ComputedFields: "_labor_rules_validate"
        Insert: {
          allow_early_clock_in?: boolean
          allow_unscheduled_clock_in?: boolean
          auto_clock_out_after_close_min?: number
          auto_punch_out_time?: string | null
          created_at?: string | null
          daily_double_time_threshold?: number | null
          daily_ot_max_wage?: number | null
          daily_ot_window?: string
          daily_overtime_threshold?: number | null
          double_time_multiplier?: number | null
          duplicate_tap_minutes?: number
          early_clock_in_minutes?: number
          field_sources?: NonNullable<Json>
          flag_rest_breaks?: boolean
          id?: string
          laws_checked_at?: string | null
          location_id: string
          long_break_grace_minutes?: number
          long_shift_hours?: number
          max_open_shift_hours?: number
          meal_break_duration?: number | null
          meal_break_hours?: number | null
          meal_break_paid?: boolean
          meal_deadline_hours?: number | null
          meal_rule_basis?: string
          meal_rule_pay_from?: string | null
          meal_waiver_max_hours?: number | null
          min_hours_between_shifts?: number | null
          minor_rules?: Json | null
          overtime_multiplier?: number | null
          pay_period_start_date?: string | null
          pay_period_type?: string
          reporting_time_enabled?: boolean
          reporting_time_max_hours?: number | null
          reporting_time_min_hours?: number | null
          rest_break_duration?: number | null
          rest_break_hours?: number | null
          rest_break_paid?: boolean
          rule_name: string
          rules_reviewed_at?: string | null
          rules_reviewed_by?: string | null
          second_meal_break_hours?: number | null
          second_meal_waiver_max_hours?: number | null
          seventh_day_rule?: boolean
          six_hour_meal_waiver_flag?: boolean
          split_shift_enabled?: boolean
          split_shift_gap_minutes?: number | null
          state_code?: string | null
          unpaid_break_min_minutes?: number
          updated_at?: string | null
          weekly_overtime_threshold?: number | null
          workweek_start_dow?: number
        }
        Update: {
          allow_early_clock_in?: boolean
          allow_unscheduled_clock_in?: boolean
          auto_clock_out_after_close_min?: number
          auto_punch_out_time?: string | null
          created_at?: string | null
          daily_double_time_threshold?: number | null
          daily_ot_max_wage?: number | null
          daily_ot_window?: string
          daily_overtime_threshold?: number | null
          double_time_multiplier?: number | null
          duplicate_tap_minutes?: number
          early_clock_in_minutes?: number
          field_sources?: NonNullable<Json>
          flag_rest_breaks?: boolean
          id?: string
          laws_checked_at?: string | null
          location_id?: string
          long_break_grace_minutes?: number
          long_shift_hours?: number
          max_open_shift_hours?: number
          meal_break_duration?: number | null
          meal_break_hours?: number | null
          meal_break_paid?: boolean
          meal_deadline_hours?: number | null
          meal_rule_basis?: string
          meal_rule_pay_from?: string | null
          meal_waiver_max_hours?: number | null
          min_hours_between_shifts?: number | null
          minor_rules?: Json | null
          overtime_multiplier?: number | null
          pay_period_start_date?: string | null
          pay_period_type?: string
          reporting_time_enabled?: boolean
          reporting_time_max_hours?: number | null
          reporting_time_min_hours?: number | null
          rest_break_duration?: number | null
          rest_break_hours?: number | null
          rest_break_paid?: boolean
          rule_name?: string
          rules_reviewed_at?: string | null
          rules_reviewed_by?: string | null
          second_meal_break_hours?: number | null
          second_meal_waiver_max_hours?: number | null
          seventh_day_rule?: boolean
          six_hour_meal_waiver_flag?: boolean
          split_shift_enabled?: boolean
          split_shift_gap_minutes?: number | null
          state_code?: string | null
          unpaid_break_min_minutes?: number
          updated_at?: string | null
          weekly_overtime_threshold?: number | null
          workweek_start_dow?: number
        }
        Relationships: [
          {
            foreignKeyName: "labor_rules_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      labor_rules_history: {
        Row: {
          after: Json | null
          before: Json | null
          changed_at: string
          changed_by: string | null
          id: string
          location_id: string
          note: string | null
          proposal_id: string | null
          source: string
        }
        ComputedFields: never
        Insert: {
          after?: Json | null
          before?: Json | null
          changed_at?: string
          changed_by?: string | null
          id?: string
          location_id: string
          note?: string | null
          proposal_id?: string | null
          source: string
        }
        Update: {
          after?: Json | null
          before?: Json | null
          changed_at?: string
          changed_by?: string | null
          id?: string
          location_id?: string
          note?: string | null
          proposal_id?: string | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "labor_rules_history_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      labor_shift_outcomes: {
        Row: {
          actual_in: string | null
          actual_out: string | null
          auto_closed: boolean
          business_date: string
          close_crew: string[]
          closer_by: string | null
          computed_at: string
          crew_size_at_out: number | null
          day_of_week: number
          edited_out: boolean
          exclude_reason: string | null
          final_sales: number | null
          final_sales_pct: number | null
          goal: number | null
          id: string
          is_closer: boolean
          location_id: string
          minutes_vs_schedule: number | null
          out_hour: number | null
          pace_pct_at_out: number | null
          position: string | null
          role: string | null
          sales_at_out: number | null
          sales_band: string | null
          scheduled_end: string
          scheduled_shift_id: string
          scheduled_start: string
          source: string
          station_id: string | null
          template_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actual_in?: string | null
          actual_out?: string | null
          auto_closed?: boolean
          business_date: string
          close_crew?: string[]
          closer_by?: string | null
          computed_at?: string
          crew_size_at_out?: number | null
          day_of_week: number
          edited_out?: boolean
          exclude_reason?: string | null
          final_sales?: number | null
          final_sales_pct?: number | null
          goal?: number | null
          id?: string
          is_closer?: boolean
          location_id: string
          minutes_vs_schedule?: number | null
          out_hour?: number | null
          pace_pct_at_out?: number | null
          position?: string | null
          role?: string | null
          sales_at_out?: number | null
          sales_band?: string | null
          scheduled_end: string
          scheduled_shift_id: string
          scheduled_start: string
          source: string
          station_id?: string | null
          template_id?: string | null
          user_id: string
        }
        Update: {
          actual_in?: string | null
          actual_out?: string | null
          auto_closed?: boolean
          business_date?: string
          close_crew?: string[]
          closer_by?: string | null
          computed_at?: string
          crew_size_at_out?: number | null
          day_of_week?: number
          edited_out?: boolean
          exclude_reason?: string | null
          final_sales?: number | null
          final_sales_pct?: number | null
          goal?: number | null
          id?: string
          is_closer?: boolean
          location_id?: string
          minutes_vs_schedule?: number | null
          out_hour?: number | null
          pace_pct_at_out?: number | null
          position?: string | null
          role?: string | null
          sales_at_out?: number | null
          sales_band?: string | null
          scheduled_end?: string
          scheduled_shift_id?: string
          scheduled_start?: string
          source?: string
          station_id?: string | null
          template_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      labor_shift_resolutions: {
        Row: {
          clock_in_punch_id: string
          created_at: string
          id: string
          location_id: string
          note: string | null
          resolution: string
          resolved_at: string
          resolved_by: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          clock_in_punch_id: string
          created_at?: string
          id?: string
          location_id: string
          note?: string | null
          resolution?: string
          resolved_at?: string
          resolved_by?: string
          user_id: string
        }
        Update: {
          clock_in_punch_id?: string
          created_at?: string
          id?: string
          location_id?: string
          note?: string | null
          resolution?: string
          resolved_at?: string
          resolved_by?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "labor_shift_resolutions_clock_in_punch_id_fkey"
            columns: ["clock_in_punch_id"]
            isOneToOne: true
            referencedRelation: "time_punches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "labor_shift_resolutions_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      labor_smart_close_settings: {
        Row: {
          enabled: boolean
          location_id: string
          note: string | null
          updated_at: string
          use_position: boolean
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          location_id: string
          note?: string | null
          updated_at?: string
          use_position?: boolean
        }
        Update: {
          enabled?: boolean
          location_id?: string
          note?: string | null
          updated_at?: string
          use_position?: boolean
        }
        Relationships: []
      }
      library_document_versions: {
        Row: {
          created_at: string
          created_by: string | null
          document_id: string
          editor_name: string | null
          id: string
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          document_id: string
          editor_name?: string | null
          id?: string
          snapshot: NonNullable<Json>
        }
        Update: {
          created_at?: string
          created_by?: string | null
          document_id?: string
          editor_name?: string | null
          id?: string
          snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "library_document_versions_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "library_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      library_documents: {
        Row: {
          body: Json | null
          brand_id: string | null
          category: string | null
          cook_time_min: number | null
          created_at: string
          created_by: string | null
          description: string | null
          doc_type: string
          file_type: string | null
          file_url: string | null
          id: string
          organization_id: string | null
          photo_url: string | null
          prep_time_min: number | null
          scope: string
          search_tsv: unknown
          servings: number | null
          step_photos: NonNullable<Json>
          steps: Json | null
          tags: string[]
          title: string
          updated_at: string
          updated_by: string | null
          video_url: string | null
          yield_qty: number | null
          yield_unit: string | null
        }
        ComputedFields: never
        Insert: {
          body?: Json | null
          brand_id?: string | null
          category?: string | null
          cook_time_min?: number | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          doc_type: string
          file_type?: string | null
          file_url?: string | null
          id?: string
          organization_id?: string | null
          photo_url?: string | null
          prep_time_min?: number | null
          scope: string
          search_tsv?: unknown
          servings?: number | null
          step_photos?: NonNullable<Json>
          steps?: Json | null
          tags?: string[]
          title: string
          updated_at?: string
          updated_by?: string | null
          video_url?: string | null
          yield_qty?: number | null
          yield_unit?: string | null
        }
        Update: {
          body?: Json | null
          brand_id?: string | null
          category?: string | null
          cook_time_min?: number | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          doc_type?: string
          file_type?: string | null
          file_url?: string | null
          id?: string
          organization_id?: string | null
          photo_url?: string | null
          prep_time_min?: number | null
          scope?: string
          search_tsv?: unknown
          servings?: number | null
          step_photos?: NonNullable<Json>
          steps?: Json | null
          tags?: string[]
          title?: string
          updated_at?: string
          updated_by?: string | null
          video_url?: string | null
          yield_qty?: number | null
          yield_unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "library_documents_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_documents_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      library_ingredients: {
        Row: {
          brand_id: string | null
          created_at: string
          created_by: string | null
          id: string
          name: string
          organization_id: string | null
          scope: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          organization_id?: string | null
          scope: string
          updated_at?: string
        }
        Update: {
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          organization_id?: string | null
          scope?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_ingredients_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_ingredients_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      library_recipe_favorites: {
        Row: {
          created_at: string
          id: string
          recipe_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          recipe_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          recipe_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_recipe_favorites_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "library_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      library_recipe_ingredients: {
        Row: {
          created_at: string
          id: string
          ingredient_id: string
          note: string | null
          quantity: number | null
          recipe_id: string
          sort_order: number
          unit: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          ingredient_id: string
          note?: string | null
          quantity?: number | null
          recipe_id: string
          sort_order?: number
          unit?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          ingredient_id?: string
          note?: string | null
          quantity?: number | null
          recipe_id?: string
          sort_order?: number
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "library_recipe_ingredients_ingredient_id_fkey"
            columns: ["ingredient_id"]
            isOneToOne: false
            referencedRelation: "library_ingredients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_recipe_ingredients_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "library_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      library_recipe_links: {
        Row: {
          created_at: string
          from_recipe_id: string
          id: string
          to_recipe_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          from_recipe_id: string
          id?: string
          to_recipe_id: string
        }
        Update: {
          created_at?: string
          from_recipe_id?: string
          id?: string
          to_recipe_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_recipe_links_from_recipe_id_fkey"
            columns: ["from_recipe_id"]
            isOneToOne: false
            referencedRelation: "library_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_recipe_links_to_recipe_id_fkey"
            columns: ["to_recipe_id"]
            isOneToOne: false
            referencedRelation: "library_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      library_settings: {
        Row: {
          brand_id: string | null
          brand_library_enabled: boolean
          created_at: string
          id: string
          org_library_enabled: boolean
          organization_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          brand_library_enabled?: boolean
          created_at?: string
          id?: string
          org_library_enabled?: boolean
          organization_id?: string | null
          updated_at?: string
        }
        Update: {
          brand_id?: string | null
          brand_library_enabled?: boolean
          created_at?: string
          id?: string
          org_library_enabled?: boolean
          organization_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_settings_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: true
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      lite_inventory_count_items: {
        Row: {
          case_qty_at_count: number | null
          case_quantity: number | null
          cost_per_inner_unit_at_count: number | null
          count_id: string
          count_mode_at_count: string
          counted_at: string
          counted_by: string | null
          created_at: string
          id: string
          inner_quantity: number | null
          item_id: string
          quantity: number
          storage_id_at_count: string | null
          unit_label_at_count: string | null
          unit_value_at_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          case_qty_at_count?: number | null
          case_quantity?: number | null
          cost_per_inner_unit_at_count?: number | null
          count_id: string
          count_mode_at_count?: string
          counted_at?: string
          counted_by?: string | null
          created_at?: string
          id?: string
          inner_quantity?: number | null
          item_id: string
          quantity?: number
          storage_id_at_count?: string | null
          unit_label_at_count?: string | null
          unit_value_at_count?: number
          updated_at?: string
        }
        Update: {
          case_qty_at_count?: number | null
          case_quantity?: number | null
          cost_per_inner_unit_at_count?: number | null
          count_id?: string
          count_mode_at_count?: string
          counted_at?: string
          counted_by?: string | null
          created_at?: string
          id?: string
          inner_quantity?: number | null
          item_id?: string
          quantity?: number
          storage_id_at_count?: string | null
          unit_label_at_count?: string | null
          unit_value_at_count?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lite_inventory_count_items_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "lite_inventory_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lite_inventory_count_items_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "lite_inventory_items"
            referencedColumns: ["id"]
          },
        ]
      }
      lite_inventory_counts: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_backfill: boolean
          location_id: string
          manual_sales_total: number | null
          period_end: string
          period_start: string
          status: string
          submitted_at: string | null
          submitted_by: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_backfill?: boolean
          location_id: string
          manual_sales_total?: number | null
          period_end: string
          period_start: string
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_backfill?: boolean
          location_id?: string
          manual_sales_total?: number | null
          period_end?: string
          period_start?: string
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lite_inventory_counts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      lite_inventory_items: {
        Row: {
          case_qty: number | null
          category: string | null
          common_label: string | null
          cost_per_inner_unit: number | null
          cost_per_unit: number | null
          count_mode: string
          created_at: string
          delivery_dows: number[] | null
          display_order: number | null
          id: string
          is_active: boolean
          item_number: string | null
          lead_time_days: number | null
          location_id: string
          match_status: string
          name: string
          order_unit: string | null
          pack_size: string | null
          par_level: number | null
          rounding_policy: string
          storage_id: string | null
          unit: string | null
          unit_label: string | null
          units_per_case: number | null
          updated_at: string
          usage_model: string
          usage_model_locked: boolean
          vendor_name_normalized: string | null
        }
        ComputedFields: never
        Insert: {
          case_qty?: number | null
          category?: string | null
          common_label?: string | null
          cost_per_inner_unit?: number | null
          cost_per_unit?: number | null
          count_mode?: string
          created_at?: string
          delivery_dows?: number[] | null
          display_order?: number | null
          id?: string
          is_active?: boolean
          item_number?: string | null
          lead_time_days?: number | null
          location_id: string
          match_status?: string
          name: string
          order_unit?: string | null
          pack_size?: string | null
          par_level?: number | null
          rounding_policy?: string
          storage_id?: string | null
          unit?: string | null
          unit_label?: string | null
          units_per_case?: number | null
          updated_at?: string
          usage_model?: string
          usage_model_locked?: boolean
          vendor_name_normalized?: string | null
        }
        Update: {
          case_qty?: number | null
          category?: string | null
          common_label?: string | null
          cost_per_inner_unit?: number | null
          cost_per_unit?: number | null
          count_mode?: string
          created_at?: string
          delivery_dows?: number[] | null
          display_order?: number | null
          id?: string
          is_active?: boolean
          item_number?: string | null
          lead_time_days?: number | null
          location_id?: string
          match_status?: string
          name?: string
          order_unit?: string | null
          pack_size?: string | null
          par_level?: number | null
          rounding_policy?: string
          storage_id?: string | null
          unit?: string | null
          unit_label?: string | null
          units_per_case?: number | null
          updated_at?: string
          usage_model?: string
          usage_model_locked?: boolean
          vendor_name_normalized?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lite_inventory_items_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lite_inventory_items_storage_id_fkey"
            columns: ["storage_id"]
            isOneToOne: false
            referencedRelation: "lite_storage_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      lite_storage_locations: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          location_id: string
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          location_id: string
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          location_id?: string
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lite_storage_locations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      lite_vendor_invoice_items: {
        Row: {
          candidate_item_id: string | null
          created_at: string
          fuzzy_score: number | null
          id: string
          invoice_id: string
          item_number: string | null
          match_status: string
          matched_item_id: string | null
          pack_size: string | null
          product_name: string
          quantity: number | null
          total_price: number | null
          unit: string | null
          unit_price: number | null
        }
        ComputedFields: never
        Insert: {
          candidate_item_id?: string | null
          created_at?: string
          fuzzy_score?: number | null
          id?: string
          invoice_id: string
          item_number?: string | null
          match_status: string
          matched_item_id?: string | null
          pack_size?: string | null
          product_name: string
          quantity?: number | null
          total_price?: number | null
          unit?: string | null
          unit_price?: number | null
        }
        Update: {
          candidate_item_id?: string | null
          created_at?: string
          fuzzy_score?: number | null
          id?: string
          invoice_id?: string
          item_number?: string | null
          match_status?: string
          matched_item_id?: string | null
          pack_size?: string | null
          product_name?: string
          quantity?: number | null
          total_price?: number | null
          unit?: string | null
          unit_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "lite_vendor_invoice_items_candidate_item_id_fkey"
            columns: ["candidate_item_id"]
            isOneToOne: false
            referencedRelation: "lite_inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lite_vendor_invoice_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "lite_vendor_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lite_vendor_invoice_items_matched_item_id_fkey"
            columns: ["matched_item_id"]
            isOneToOne: false
            referencedRelation: "lite_inventory_items"
            referencedColumns: ["id"]
          },
        ]
      }
      lite_vendor_invoices: {
        Row: {
          created_at: string
          delivery_date: string | null
          id: string
          invoice_date: string | null
          invoice_number: string | null
          location_id: string
          parsed_at: string | null
          status: string
          storage_path: string | null
          total_amount: number | null
          updated_at: string
          uploaded_by: string | null
          vendor_name: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery_date?: string | null
          id?: string
          invoice_date?: string | null
          invoice_number?: string | null
          location_id: string
          parsed_at?: string | null
          status?: string
          storage_path?: string | null
          total_amount?: number | null
          updated_at?: string
          uploaded_by?: string | null
          vendor_name?: string | null
        }
        Update: {
          created_at?: string
          delivery_date?: string | null
          id?: string
          invoice_date?: string | null
          invoice_number?: string | null
          location_id?: string
          parsed_at?: string | null
          status?: string
          storage_path?: string | null
          total_amount?: number | null
          updated_at?: string
          uploaded_by?: string | null
          vendor_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lite_vendor_invoices_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      lite_vendor_order_schedule: {
        Row: {
          created_at: string
          delivery_day: number | null
          id: string
          location_id: string
          order_day: number
          updated_at: string
          vendor_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery_day?: number | null
          id?: string
          location_id: string
          order_day: number
          updated_at?: string
          vendor_name: string
        }
        Update: {
          created_at?: string
          delivery_day?: number | null
          id?: string
          location_id?: string
          order_day?: number
          updated_at?: string
          vendor_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "lite_vendor_order_schedule_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_closures: {
        Row: {
          closure_date: string
          created_at: string
          created_by: string | null
          id: string
          label: string | null
          location_id: string
        }
        ComputedFields: never
        Insert: {
          closure_date: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string | null
          location_id: string
        }
        Update: {
          closure_date?: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string | null
          location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_closures_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_google_review_items: {
        Row: {
          created_at: string
          google_review_id: string
          id: string
          location_id: string
          publish_time: string | null
          review: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          google_review_id: string
          id?: string
          location_id: string
          publish_time?: string | null
          review: NonNullable<Json>
        }
        Update: {
          created_at?: string
          google_review_id?: string
          id?: string
          location_id?: string
          publish_time?: string | null
          review?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "location_google_review_items_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_google_reviews: {
        Row: {
          active: boolean
          created_at: string
          fetched_at: string | null
          google_maps_uri: string | null
          last_error: string | null
          last_full_fetch_at: string | null
          location_id: string
          place_id: string
          rating: number | null
          reviews: NonNullable<Json>
          updated_at: string
          user_rating_count: number | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          fetched_at?: string | null
          google_maps_uri?: string | null
          last_error?: string | null
          last_full_fetch_at?: string | null
          location_id: string
          place_id: string
          rating?: number | null
          reviews?: NonNullable<Json>
          updated_at?: string
          user_rating_count?: number | null
        }
        Update: {
          active?: boolean
          created_at?: string
          fetched_at?: string | null
          google_maps_uri?: string | null
          last_error?: string | null
          last_full_fetch_at?: string | null
          location_id?: string
          place_id?: string
          rating?: number | null
          reviews?: NonNullable<Json>
          updated_at?: string
          user_rating_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "location_google_reviews_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_holiday_closures: {
        Row: {
          created_at: string
          created_by: string | null
          holiday_key: string
          id: string
          location_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          holiday_key: string
          id?: string
          location_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          holiday_key?: string
          id?: string
          location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_holiday_closures_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_hours: {
        Row: {
          close_time: string | null
          created_at: string
          day_of_week: number
          id: string
          is_closed: boolean
          location_id: string
          open_time: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          close_time?: string | null
          created_at?: string
          day_of_week: number
          id?: string
          is_closed?: boolean
          location_id: string
          open_time?: string | null
          updated_at?: string
        }
        Update: {
          close_time?: string | null
          created_at?: string
          day_of_week?: number
          id?: string
          is_closed?: boolean
          location_id?: string
          open_time?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_hours_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_integrations: {
        Row: {
          backfill_anchor_date: string | null
          backfill_completed_at: string | null
          backfill_days_completed: number | null
          backfill_error: string | null
          backfill_last_progress_at: string | null
          backfill_resume_date: string | null
          backfill_started_at: string | null
          backfill_status: string | null
          cached_token_gw: string | null
          created_at: string
          credentials: NonNullable<Json>
          id: string
          integration_type: string
          is_active: boolean
          location_id: string
          pfg_auto_revert_on_failure: boolean
          pfg_keep_alive_minutes: number
          pfg_last_keep_alive_at: string | null
          rebuild_completed_at: string | null
          rebuild_error: string | null
          rebuild_stage: string | null
          token_expires_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          backfill_anchor_date?: string | null
          backfill_completed_at?: string | null
          backfill_days_completed?: number | null
          backfill_error?: string | null
          backfill_last_progress_at?: string | null
          backfill_resume_date?: string | null
          backfill_started_at?: string | null
          backfill_status?: string | null
          cached_token_gw?: string | null
          created_at?: string
          credentials?: NonNullable<Json>
          id?: string
          integration_type: string
          is_active?: boolean
          location_id: string
          pfg_auto_revert_on_failure?: boolean
          pfg_keep_alive_minutes?: number
          pfg_last_keep_alive_at?: string | null
          rebuild_completed_at?: string | null
          rebuild_error?: string | null
          rebuild_stage?: string | null
          token_expires_at?: string | null
          updated_at?: string
        }
        Update: {
          backfill_anchor_date?: string | null
          backfill_completed_at?: string | null
          backfill_days_completed?: number | null
          backfill_error?: string | null
          backfill_last_progress_at?: string | null
          backfill_resume_date?: string | null
          backfill_started_at?: string | null
          backfill_status?: string | null
          cached_token_gw?: string | null
          created_at?: string
          credentials?: NonNullable<Json>
          id?: string
          integration_type?: string
          is_active?: boolean
          location_id?: string
          pfg_auto_revert_on_failure?: boolean
          pfg_keep_alive_minutes?: number
          pfg_last_keep_alive_at?: string | null
          rebuild_completed_at?: string | null
          rebuild_error?: string | null
          rebuild_stage?: string | null
          token_expires_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_integrations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_nudge_templates: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          is_default: boolean
          location_id: string
          name: string
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_default?: boolean
          location_id: string
          name: string
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_default?: boolean
          location_id?: string
          name?: string
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "location_nudge_templates_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_pack_lens_pins: {
        Row: {
          brand_template_id: string
          created_at: string
          location_id: string
          pack_config_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          brand_template_id: string
          created_at?: string
          location_id: string
          pack_config_id: string
          reason?: string
        }
        Update: {
          brand_template_id?: string
          created_at?: string
          location_id?: string
          pack_config_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_pack_lens_pins_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_pack_lens_pins_pack_config_id_fkey"
            columns: ["pack_config_id"]
            isOneToOne: false
            referencedRelation: "brand_pack_configs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_pack_lens_pins_pack_config_id_fkey"
            columns: ["pack_config_id"]
            isOneToOne: false
            referencedRelation: "v_store_pack_lens"
            referencedColumns: ["pack_config_id"]
          },
        ]
      }
      location_pack_seen_ledger: {
        Row: {
          brand_template_id: string
          created_at: string
          id: string
          last_seen_at: string
          location_id: string
          pack_structure_key: string
          updated_at: string
          vendor_source: string
        }
        ComputedFields: never
        Insert: {
          brand_template_id: string
          created_at?: string
          id?: string
          last_seen_at?: string
          location_id: string
          pack_structure_key: string
          updated_at?: string
          vendor_source: string
        }
        Update: {
          brand_template_id?: string
          created_at?: string
          id?: string
          last_seen_at?: string
          location_id?: string
          pack_structure_key?: string
          updated_at?: string
          vendor_source?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_pack_seen_ledger_brand_template_id_fkey"
            columns: ["brand_template_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_pack_seen_ledger_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_pack_selections: {
        Row: {
          active_pack_config_id: string
          brand_template_id: string
          is_default: boolean
          location_id: string
          selected_at: string
          selected_by: string | null
        }
        ComputedFields: never
        Insert: {
          active_pack_config_id: string
          brand_template_id: string
          is_default?: boolean
          location_id: string
          selected_at?: string
          selected_by?: string | null
        }
        Update: {
          active_pack_config_id?: string
          brand_template_id?: string
          is_default?: boolean
          location_id?: string
          selected_at?: string
          selected_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "location_pack_selections_active_pack_config_id_fkey"
            columns: ["active_pack_config_id"]
            isOneToOne: false
            referencedRelation: "brand_pack_configs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_pack_selections_active_pack_config_id_fkey"
            columns: ["active_pack_config_id"]
            isOneToOne: false
            referencedRelation: "v_store_pack_lens"
            referencedColumns: ["pack_config_id"]
          },
          {
            foreignKeyName: "location_pack_selections_brand_template_id_fkey"
            columns: ["brand_template_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_pack_selections_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_plan_overrides: {
        Row: {
          created_at: string
          forced_plan_id: string | null
          is_hidden_from_chooser: boolean
          location_id: string
          notes: string | null
          skip_trial: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          forced_plan_id?: string | null
          is_hidden_from_chooser?: boolean
          location_id: string
          notes?: string | null
          skip_trial?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          forced_plan_id?: string | null
          is_hidden_from_chooser?: boolean
          location_id?: string
          notes?: string | null
          skip_trial?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_plan_overrides_forced_plan_id_fkey"
            columns: ["forced_plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_plan_overrides_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_settings: {
        Row: {
          am_safe_count_window_minutes: number
          average_pizza_price: number | null
          background_temp_reads_enabled: boolean
          bank_verification_enabled: boolean
          birthday_events_enabled: boolean | null
          blackout_dates: string[] | null
          break_coverage_enabled: boolean
          created_at: string
          day_part_am_cutoff: string
          digital_orient_reads_enabled: boolean
          drawer_bank: number
          drawer_count_notifications_enabled: boolean
          hours_close: string | null
          hours_open: string | null
          id: string
          inventory_period_cutoff: string
          inventory_period_end_day: number
          labor_percentage_target: number | null
          location_id: string
          ncns_alert_minutes: number | null
          pizza_sales_percentage: number | null
          pm_safe_count_window_minutes: number
          punch_clock_background_url: string | null
          punch_clock_overlay_text: string | null
          punch_clock_text_color: string | null
          punch_clock_text_shadow: boolean | null
          safe_count_notifications_enabled: boolean
          safe_target: number
          schedule_approval_enabled: boolean
          schedule_approval_mode: string
          schedule_approval_roles: Database["public"]["Enums"]["app_role"][]
          short_staffed_threshold: number
          stations_enabled: boolean
          tablet_mode_enabled: boolean
          tablet_mode_min_pin_length: number
          team_member_sales_view_enabled: boolean
          time_off_cutoff_day: number
          time_off_cutoff_days_before: number
          time_off_cutoff_enabled: boolean
          time_off_cutoff_time: string
          timezone: string
          tip_pooling_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          am_safe_count_window_minutes?: number
          average_pizza_price?: number | null
          background_temp_reads_enabled?: boolean
          bank_verification_enabled?: boolean
          birthday_events_enabled?: boolean | null
          blackout_dates?: string[] | null
          break_coverage_enabled?: boolean
          created_at?: string
          day_part_am_cutoff?: string
          digital_orient_reads_enabled?: boolean
          drawer_bank?: number
          drawer_count_notifications_enabled?: boolean
          hours_close?: string | null
          hours_open?: string | null
          id?: string
          inventory_period_cutoff?: string
          inventory_period_end_day?: number
          labor_percentage_target?: number | null
          location_id: string
          ncns_alert_minutes?: number | null
          pizza_sales_percentage?: number | null
          pm_safe_count_window_minutes?: number
          punch_clock_background_url?: string | null
          punch_clock_overlay_text?: string | null
          punch_clock_text_color?: string | null
          punch_clock_text_shadow?: boolean | null
          safe_count_notifications_enabled?: boolean
          safe_target?: number
          schedule_approval_enabled?: boolean
          schedule_approval_mode?: string
          schedule_approval_roles?: Database["public"]["Enums"]["app_role"][]
          short_staffed_threshold?: number
          stations_enabled?: boolean
          tablet_mode_enabled?: boolean
          tablet_mode_min_pin_length?: number
          team_member_sales_view_enabled?: boolean
          time_off_cutoff_day?: number
          time_off_cutoff_days_before?: number
          time_off_cutoff_enabled?: boolean
          time_off_cutoff_time?: string
          timezone?: string
          tip_pooling_enabled?: boolean
          updated_at?: string
        }
        Update: {
          am_safe_count_window_minutes?: number
          average_pizza_price?: number | null
          background_temp_reads_enabled?: boolean
          bank_verification_enabled?: boolean
          birthday_events_enabled?: boolean | null
          blackout_dates?: string[] | null
          break_coverage_enabled?: boolean
          created_at?: string
          day_part_am_cutoff?: string
          digital_orient_reads_enabled?: boolean
          drawer_bank?: number
          drawer_count_notifications_enabled?: boolean
          hours_close?: string | null
          hours_open?: string | null
          id?: string
          inventory_period_cutoff?: string
          inventory_period_end_day?: number
          labor_percentage_target?: number | null
          location_id?: string
          ncns_alert_minutes?: number | null
          pizza_sales_percentage?: number | null
          pm_safe_count_window_minutes?: number
          punch_clock_background_url?: string | null
          punch_clock_overlay_text?: string | null
          punch_clock_text_color?: string | null
          punch_clock_text_shadow?: boolean | null
          safe_count_notifications_enabled?: boolean
          safe_target?: number
          schedule_approval_enabled?: boolean
          schedule_approval_mode?: string
          schedule_approval_roles?: Database["public"]["Enums"]["app_role"][]
          short_staffed_threshold?: number
          stations_enabled?: boolean
          tablet_mode_enabled?: boolean
          tablet_mode_min_pin_length?: number
          team_member_sales_view_enabled?: boolean
          time_off_cutoff_day?: number
          time_off_cutoff_days_before?: number
          time_off_cutoff_enabled?: boolean
          time_off_cutoff_time?: string
          timezone?: string
          tip_pooling_enabled?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_settings_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_stations: {
        Row: {
          color: string
          created_at: string
          id: string
          is_active: boolean
          location_id: string
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          id?: string
          is_active?: boolean
          location_id: string
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          is_active?: boolean
          location_id?: string
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_stations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      location_timezone_pending: {
        Row: {
          address: string | null
          created_at: string
          current_tz: string | null
          derived_state: string | null
          id: string
          kind: string
          location_id: string
          proposed_tz: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          current_tz?: string | null
          derived_state?: string | null
          id?: string
          kind?: string
          location_id: string
          proposed_tz?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          current_tz?: string | null
          derived_state?: string | null
          id?: string
          kind?: string
          location_id?: string
          proposed_tz?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_timezone_pending_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      locations: {
        Row: {
          address: string | null
          billing_initiated_at: string | null
          billing_initiated_by: string | null
          billing_initiated_email: string | null
          brand_id: string | null
          created_at: string
          created_by: string | null
          deactivated_at: string | null
          deactivated_by: string | null
          deactivated_by_org: boolean
          fresh_kds_active: boolean
          fresh_kds_location_id: string | null
          id: string
          inventory_configured: boolean
          inventory_enabled: boolean
          inventory_mode: string
          is_active: boolean
          is_test_location: boolean
          last_deployed_at: string | null
          latitude: number | null
          legs_enabled: boolean | null
          lens_enabled: boolean
          location_type: string
          longitude: number | null
          name: string
          organization_id: string | null
          requires_super_admin: boolean
          store_number: string | null
          updated_at: string
          vendor_territory: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          billing_initiated_at?: string | null
          billing_initiated_by?: string | null
          billing_initiated_email?: string | null
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          deactivated_at?: string | null
          deactivated_by?: string | null
          deactivated_by_org?: boolean
          fresh_kds_active?: boolean
          fresh_kds_location_id?: string | null
          id?: string
          inventory_configured?: boolean
          inventory_enabled?: boolean
          inventory_mode?: string
          is_active?: boolean
          is_test_location?: boolean
          last_deployed_at?: string | null
          latitude?: number | null
          legs_enabled?: boolean | null
          lens_enabled?: boolean
          location_type?: string
          longitude?: number | null
          name: string
          organization_id?: string | null
          requires_super_admin?: boolean
          store_number?: string | null
          updated_at?: string
          vendor_territory?: string | null
        }
        Update: {
          address?: string | null
          billing_initiated_at?: string | null
          billing_initiated_by?: string | null
          billing_initiated_email?: string | null
          brand_id?: string | null
          created_at?: string
          created_by?: string | null
          deactivated_at?: string | null
          deactivated_by?: string | null
          deactivated_by_org?: boolean
          fresh_kds_active?: boolean
          fresh_kds_location_id?: string | null
          id?: string
          inventory_configured?: boolean
          inventory_enabled?: boolean
          inventory_mode?: string
          is_active?: boolean
          is_test_location?: boolean
          last_deployed_at?: string | null
          latitude?: number | null
          legs_enabled?: boolean | null
          lens_enabled?: boolean
          location_type?: string
          longitude?: number | null
          name?: string
          organization_id?: string | null
          requires_super_admin?: boolean
          store_number?: string | null
          updated_at?: string
          vendor_territory?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "locations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      logbook_audit: {
        Row: {
          action: string
          created_at: string
          employee_id: string
          employee_name: string | null
          entry_id: string
          entry_title: string | null
          entry_type: string
          id: string
          location_id: string | null
          metadata: Json | null
          performed_by: string | null
          performed_by_name: string | null
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          employee_id: string
          employee_name?: string | null
          entry_id: string
          entry_title?: string | null
          entry_type?: string
          id?: string
          location_id?: string | null
          metadata?: Json | null
          performed_by?: string | null
          performed_by_name?: string | null
          reason?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          employee_id?: string
          employee_name?: string | null
          entry_id?: string
          entry_title?: string | null
          entry_type?: string
          id?: string
          location_id?: string | null
          metadata?: Json | null
          performed_by?: string | null
          performed_by_name?: string | null
          reason?: string | null
        }
        Relationships: []
      }
      logbook_categories: {
        Row: {
          alert_enabled: boolean
          created_at: string
          created_by: string | null
          display_order: number
          id: string
          is_active: boolean
          location_id: string | null
          name: string
          push_notification_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_enabled?: boolean
          created_at?: string
          created_by?: string | null
          display_order?: number
          id?: string
          is_active?: boolean
          location_id?: string | null
          name: string
          push_notification_enabled?: boolean
          updated_at?: string
        }
        Update: {
          alert_enabled?: boolean
          created_at?: string
          created_by?: string | null
          display_order?: number
          id?: string
          is_active?: boolean
          location_id?: string | null
          name?: string
          push_notification_enabled?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "logbook_categories_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "logbook_categories_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      logbook_entries: {
        Row: {
          category_id: string
          created_at: string
          created_by: string
          entry_date: string
          followup_completed_at: string | null
          followup_completed_by: string | null
          id: string
          location_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          created_at?: string
          created_by: string
          entry_date: string
          followup_completed_at?: string | null
          followup_completed_by?: string | null
          id?: string
          location_id?: string | null
          updated_at?: string
        }
        Update: {
          category_id?: string
          created_at?: string
          created_by?: string
          entry_date?: string
          followup_completed_at?: string | null
          followup_completed_by?: string | null
          id?: string
          location_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "logbook_entries_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "logbook_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "logbook_entries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "logbook_entries_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      logbook_entry_values: {
        Row: {
          attachment_url: string | null
          created_at: string
          entry_id: string
          field_id: string
          id: string
          value_date: string | null
          value_number: number | null
          value_text: string | null
        }
        ComputedFields: never
        Insert: {
          attachment_url?: string | null
          created_at?: string
          entry_id: string
          field_id: string
          id?: string
          value_date?: string | null
          value_number?: number | null
          value_text?: string | null
        }
        Update: {
          attachment_url?: string | null
          created_at?: string
          entry_id?: string
          field_id?: string
          id?: string
          value_date?: string | null
          value_number?: number | null
          value_text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "logbook_entry_values_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "logbook_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "logbook_entry_values_field_id_fkey"
            columns: ["field_id"]
            isOneToOne: false
            referencedRelation: "logbook_fields"
            referencedColumns: ["id"]
          },
        ]
      }
      logbook_fields: {
        Row: {
          category_id: string
          created_at: string
          display_order: number
          field_name: string
          field_type: string
          id: string
          is_required: boolean
          options: Json | null
        }
        ComputedFields: never
        Insert: {
          category_id: string
          created_at?: string
          display_order?: number
          field_name: string
          field_type: string
          id?: string
          is_required?: boolean
          options?: Json | null
        }
        Update: {
          category_id?: string
          created_at?: string
          display_order?: number
          field_name?: string
          field_type?: string
          id?: string
          is_required?: boolean
          options?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "logbook_fields_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "logbook_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      logbook_template_categories: {
        Row: {
          alert_enabled: boolean
          created_at: string
          display_order: number
          id: string
          is_active: boolean
          name: string
          push_notification_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_enabled?: boolean
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          name: string
          push_notification_enabled?: boolean
          updated_at?: string
        }
        Update: {
          alert_enabled?: boolean
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          name?: string
          push_notification_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      logbook_template_fields: {
        Row: {
          created_at: string
          display_order: number
          field_name: string
          field_type: string
          id: string
          is_required: boolean
          options: Json | null
          template_category_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          field_name: string
          field_type: string
          id?: string
          is_required?: boolean
          options?: Json | null
          template_category_id: string
        }
        Update: {
          created_at?: string
          display_order?: number
          field_name?: string
          field_type?: string
          id?: string
          is_required?: boolean
          options?: Json | null
          template_category_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "logbook_template_fields_template_category_id_fkey"
            columns: ["template_category_id"]
            isOneToOne: false
            referencedRelation: "logbook_template_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      maintenance_queue: {
        Row: {
          completed_at: string | null
          created_at: string
          error_message: string | null
          id: string
          location_id: string | null
          not_before: string | null
          retry_count: number
          started_at: string | null
          status: string
          target_date: string
          task_type: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          location_id?: string | null
          not_before?: string | null
          retry_count?: number
          started_at?: string | null
          status?: string
          target_date: string
          task_type: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          location_id?: string | null
          not_before?: string | null
          retry_count?: number
          started_at?: string | null
          status?: string
          target_date?: string
          task_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "maintenance_queue_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      maintenance_task_logs: {
        Row: {
          completed_at: string
          details: Json | null
          id: string
          run_date: string
          status: string
          task_name: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          details?: Json | null
          id?: string
          run_date: string
          status?: string
          task_name: string
        }
        Update: {
          completed_at?: string
          details?: Json | null
          id?: string
          run_date?: string
          status?: string
          task_name?: string
        }
        Relationships: []
      }
      menu_price_overrides: {
        Row: {
          blueprint_id: string
          created_at: string
          id: string
          location_id: string
          menu_price: number
          tpd_fee_pct: number | null
          tpd_upcharge_pct: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          blueprint_id: string
          created_at?: string
          id?: string
          location_id: string
          menu_price?: number
          tpd_fee_pct?: number | null
          tpd_upcharge_pct?: number | null
          updated_at?: string
        }
        Update: {
          blueprint_id?: string
          created_at?: string
          id?: string
          location_id?: string
          menu_price?: number
          tpd_fee_pct?: number | null
          tpd_upcharge_pct?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_price_overrides_blueprint_id_fkey"
            columns: ["blueprint_id"]
            isOneToOne: false
            referencedRelation: "recipe_blueprints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menu_price_overrides_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reactions: {
        Row: {
          created_at: string
          id: string
          message_id: string
          reaction: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message_id: string
          reaction: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string
          reaction?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      message_read_receipts: {
        Row: {
          id: string
          message_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          message_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          id?: string
          message_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_read_receipts_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_read_receipts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          attachment_type: string | null
          attachment_url: string | null
          chat_id: string
          content: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          is_deleted_for_everyone: boolean
          parent_message_id: string | null
          scheduled_at: string | null
          sender_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attachment_type?: string | null
          attachment_url?: string | null
          chat_id: string
          content?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          is_deleted_for_everyone?: boolean
          parent_message_id?: string | null
          scheduled_at?: string | null
          sender_id: string
          updated_at?: string
        }
        Update: {
          attachment_type?: string | null
          attachment_url?: string | null
          chat_id?: string
          content?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          is_deleted_for_everyone?: boolean
          parent_message_id?: string | null
          scheduled_at?: string | null
          sender_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_parent_message_id_fkey"
            columns: ["parent_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      name_fix_backup_applications_20261207: {
        Row: {
          backed_up_at: string | null
          full_name: string | null
          id: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          full_name?: string | null
          id?: string | null
        }
        Update: {
          backed_up_at?: string | null
          full_name?: string | null
          id?: string | null
        }
        Relationships: []
      }
      name_fix_backup_profiles_20261207: {
        Row: {
          backed_up_at: string | null
          full_name: string | null
          id: string | null
          nickname: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          full_name?: string | null
          id?: string | null
          nickname?: string | null
        }
        Update: {
          backed_up_at?: string | null
          full_name?: string | null
          id?: string | null
          nickname?: string | null
        }
        Relationships: []
      }
      notification_inbox: {
        Row: {
          created_at: string
          dedupe_key: string
          headline: string
          held: boolean
          id: string
          link_url: string | null
          location_id: string | null
          notification_type: string
          seen_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dedupe_key: string
          headline: string
          held?: boolean
          id?: string
          link_url?: string | null
          location_id?: string | null
          notification_type: string
          seen_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          dedupe_key?: string
          headline?: string
          held?: boolean
          id?: string
          link_url?: string | null
          location_id?: string | null
          notification_type?: string
          seen_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      notification_preferences: {
        Row: {
          announcements: boolean
          arcade_scores: boolean
          certification_expiring: boolean
          chat_messages: boolean
          created_at: string
          id: string
          late_arrivals: boolean
          overdue_checklists: boolean
          schedule_updates: boolean
          shift_approvals: boolean
          shift_reminders: boolean
          support_tickets: boolean | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          announcements?: boolean
          arcade_scores?: boolean
          certification_expiring?: boolean
          chat_messages?: boolean
          created_at?: string
          id?: string
          late_arrivals?: boolean
          overdue_checklists?: boolean
          schedule_updates?: boolean
          shift_approvals?: boolean
          shift_reminders?: boolean
          support_tickets?: boolean | null
          updated_at?: string
          user_id: string
        }
        Update: {
          announcements?: boolean
          arcade_scores?: boolean
          certification_expiring?: boolean
          chat_messages?: boolean
          created_at?: string
          id?: string
          late_arrivals?: boolean
          overdue_checklists?: boolean
          schedule_updates?: boolean
          shift_approvals?: boolean
          shift_reminders?: boolean
          support_tickets?: boolean | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notified_subscriptions: {
        Row: {
          location_id: string | null
          notified_at: string
          organization_id: string | null
          stripe_subscription_id: string
        }
        ComputedFields: never
        Insert: {
          location_id?: string | null
          notified_at?: string
          organization_id?: string | null
          stripe_subscription_id: string
        }
        Update: {
          location_id?: string | null
          notified_at?: string
          organization_id?: string | null
          stripe_subscription_id?: string
        }
        Relationships: []
      }
      nudge_log: {
        Row: {
          batch_id: string
          business_date: string
          created_at: string
          id: string
          location_id: string
          message_raw: string
          message_sent: string
          organization_id: string | null
          push_status: string
          recipient_id: string
          sender_id: string
          source: string
          target_family_id: string
          target_id: string
          target_title: string
          target_type: string
          template_id: string | null
        }
        ComputedFields: never
        Insert: {
          batch_id: string
          business_date: string
          created_at?: string
          id?: string
          location_id: string
          message_raw: string
          message_sent: string
          organization_id?: string | null
          push_status?: string
          recipient_id: string
          sender_id: string
          source: string
          target_family_id: string
          target_id: string
          target_title: string
          target_type: string
          template_id?: string | null
        }
        Update: {
          batch_id?: string
          business_date?: string
          created_at?: string
          id?: string
          location_id?: string
          message_raw?: string
          message_sent?: string
          organization_id?: string | null
          push_status?: string
          recipient_id?: string
          sender_id?: string
          source?: string
          target_family_id?: string
          target_id?: string
          target_title?: string
          target_type?: string
          template_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nudge_log_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_completions: {
        Row: {
          completed_at: string
          id: string
          skipped: boolean
          tour_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          id?: string
          skipped?: boolean
          tour_id?: string
          user_id: string
        }
        Update: {
          completed_at?: string
          id?: string
          skipped?: boolean
          tour_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "onboarding_completions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      opus_resource_index: {
        Row: {
          created_at: string
          id: string
          location_id: string
          media_url: string | null
          opus_id: string | null
          resource_type: string
          theo_knowledge_id: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          location_id: string
          media_url?: string | null
          opus_id?: string | null
          resource_type?: string
          theo_knowledge_id?: string | null
          title: string
        }
        Update: {
          created_at?: string
          id?: string
          location_id?: string
          media_url?: string | null
          opus_id?: string | null
          resource_type?: string
          theo_knowledge_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "opus_resource_index_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opus_resource_index_theo_knowledge_id_fkey"
            columns: ["theo_knowledge_id"]
            isOneToOne: false
            referencedRelation: "theo_knowledge"
            referencedColumns: ["id"]
          },
        ]
      }
      opus_training_modules: {
        Row: {
          completion_pct: number
          created_at: string
          id: string
          last_synced_at: string
          location_id: string
          module_name: string
          opus_employee_name: string
          opus_module_id: string | null
          task_id: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          completion_pct?: number
          created_at?: string
          id?: string
          last_synced_at?: string
          location_id: string
          module_name: string
          opus_employee_name: string
          opus_module_id?: string | null
          task_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          completion_pct?: number
          created_at?: string
          id?: string
          last_synced_at?: string
          location_id?: string
          module_name?: string
          opus_employee_name?: string
          opus_module_id?: string | null
          task_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "opus_training_modules_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opus_training_modules_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "temporary_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opus_training_modules_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      order_recommendations: {
        Row: {
          actual_ordered_qty: number | null
          actual_usage_qty: number | null
          as_of_date: string
          coverage_end: string
          coverage_start: string
          created_at: string
          forecast_qty: number
          generated_at: string
          id: string
          item_id: string
          level_used: number | null
          location_id: string
          projected_on_hand: number | null
          recommended_cases: number | null
          recommended_qty: number
          safety_stock: number | null
          shape_source: string | null
          trend_factor: number | null
        }
        ComputedFields: never
        Insert: {
          actual_ordered_qty?: number | null
          actual_usage_qty?: number | null
          as_of_date: string
          coverage_end: string
          coverage_start: string
          created_at?: string
          forecast_qty: number
          generated_at?: string
          id?: string
          item_id: string
          level_used?: number | null
          location_id: string
          projected_on_hand?: number | null
          recommended_cases?: number | null
          recommended_qty: number
          safety_stock?: number | null
          shape_source?: string | null
          trend_factor?: number | null
        }
        Update: {
          actual_ordered_qty?: number | null
          actual_usage_qty?: number | null
          as_of_date?: string
          coverage_end?: string
          coverage_start?: string
          created_at?: string
          forecast_qty?: number
          generated_at?: string
          id?: string
          item_id?: string
          level_used?: number | null
          location_id?: string
          projected_on_hand?: number | null
          recommended_cases?: number | null
          recommended_qty?: number
          safety_stock?: number | null
          shape_source?: string | null
          trend_factor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "order_recommendations_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "lite_inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_recommendations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          id: string
          org_role: string
          organization_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          org_role?: string
          organization_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          org_role?: string
          organization_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_positions: {
        Row: {
          created_at: string | null
          id: string
          name: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          name: string
          organization_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_positions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          brand_id: string | null
          brand_name: string | null
          created_at: string
          deactivated_at: string | null
          deactivated_by: string | null
          id: string
          is_active: boolean
          logo_url: string | null
          name: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          brand_name?: string | null
          created_at?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          id?: string
          is_active?: boolean
          logo_url?: string | null
          name: string
          slug: string
          updated_at?: string
        }
        Update: {
          brand_id?: string | null
          brand_name?: string | null
          created_at?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          id?: string
          is_active?: boolean
          logo_url?: string | null
          name?: string
          slug?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizations_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      ovation_integrations: {
        Row: {
          auth_token: string | null
          brand_id: string | null
          cognito_password: string | null
          cognito_username: string | null
          company_id: string
          created_at: string
          id: string
          is_active: boolean | null
          token_updated_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_token?: string | null
          brand_id?: string | null
          cognito_password?: string | null
          cognito_username?: string | null
          company_id: string
          created_at?: string
          id?: string
          is_active?: boolean | null
          token_updated_at?: string | null
          updated_at?: string
        }
        Update: {
          auth_token?: string | null
          brand_id?: string | null
          cognito_password?: string | null
          cognito_username?: string | null
          company_id?: string
          created_at?: string
          id?: string
          is_active?: boolean | null
          token_updated_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ovation_integrations_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: true
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      ovation_location_mappings: {
        Row: {
          auth_token: string | null
          cognito_password: string | null
          cognito_username: string | null
          company_id: string | null
          created_at: string
          id: string
          location_id: string | null
          ovation_location_id: string
          token_updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          auth_token?: string | null
          cognito_password?: string | null
          cognito_username?: string | null
          company_id?: string | null
          created_at?: string
          id?: string
          location_id?: string | null
          ovation_location_id: string
          token_updated_at?: string | null
        }
        Update: {
          auth_token?: string | null
          cognito_password?: string | null
          cognito_username?: string | null
          company_id?: string | null
          created_at?: string
          id?: string
          location_id?: string | null
          ovation_location_id?: string
          token_updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ovation_location_mappings_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      pa_catalog_items: {
        Row: {
          category: string | null
          created_at: string
          description: string
          id: string
          last_seen_at: string
          location_id: string
          master_product_code: string | null
          master_product_id: string | null
          pa_internal_id: string | null
          pa_item_id: string
          pa_product_id: string | null
          pack_size: string | null
          unit_price: number | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          description?: string
          id?: string
          last_seen_at?: string
          location_id: string
          master_product_code?: string | null
          master_product_id?: string | null
          pa_internal_id?: string | null
          pa_item_id: string
          pa_product_id?: string | null
          pack_size?: string | null
          unit_price?: number | null
        }
        Update: {
          category?: string | null
          created_at?: string
          description?: string
          id?: string
          last_seen_at?: string
          location_id?: string
          master_product_code?: string | null
          master_product_id?: string | null
          pa_internal_id?: string | null
          pa_item_id?: string
          pa_product_id?: string | null
          pack_size?: string | null
          unit_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pa_catalog_items_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      pa_orders: {
        Row: {
          bound_to_count_id: string | null
          created_at: string
          delivery_date: string | null
          id: string
          items: Json | null
          location_id: string
          order_date: string
          order_number: string | null
          pa_order_id: string
          raw_data: Json | null
          status: string | null
          total_amount: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bound_to_count_id?: string | null
          created_at?: string
          delivery_date?: string | null
          id?: string
          items?: Json | null
          location_id: string
          order_date: string
          order_number?: string | null
          pa_order_id: string
          raw_data?: Json | null
          status?: string | null
          total_amount?: number | null
          updated_at?: string
        }
        Update: {
          bound_to_count_id?: string | null
          created_at?: string
          delivery_date?: string | null
          id?: string
          items?: Json | null
          location_id?: string
          order_date?: string
          order_number?: string | null
          pa_order_id?: string
          raw_data?: Json | null
          status?: string | null
          total_amount?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pa_orders_bound_to_count_id_fkey"
            columns: ["bound_to_count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pa_orders_bound_to_count_id_fkey"
            columns: ["bound_to_count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts_live"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pa_orders_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      pack_config_seed_log: {
        Row: {
          brand_template_id: string | null
          common_unit: string | null
          cost_per_common_unit: number | null
          count_units_per_case: number | null
          created_at: string
          dry_run: boolean
          existing_config_id: string | null
          id: string
          inner_qty: number | null
          inner_type: string | null
          outer_qty: number | null
          pack_string: string | null
          run_id: string
          status: string
          vendor: string | null
          vendor_item_id: string | null
        }
        ComputedFields: never
        Insert: {
          brand_template_id?: string | null
          common_unit?: string | null
          cost_per_common_unit?: number | null
          count_units_per_case?: number | null
          created_at?: string
          dry_run?: boolean
          existing_config_id?: string | null
          id?: string
          inner_qty?: number | null
          inner_type?: string | null
          outer_qty?: number | null
          pack_string?: string | null
          run_id: string
          status?: string
          vendor?: string | null
          vendor_item_id?: string | null
        }
        Update: {
          brand_template_id?: string | null
          common_unit?: string | null
          cost_per_common_unit?: number | null
          count_units_per_case?: number | null
          created_at?: string
          dry_run?: boolean
          existing_config_id?: string | null
          id?: string
          inner_qty?: number | null
          inner_type?: string | null
          outer_qty?: number | null
          pack_string?: string | null
          run_id?: string
          status?: string
          vendor?: string | null
          vendor_item_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pack_config_seed_log_brand_template_id_fkey"
            columns: ["brand_template_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pack_config_seed_log_existing_config_id_fkey"
            columns: ["existing_config_id"]
            isOneToOne: false
            referencedRelation: "brand_pack_configs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pack_config_seed_log_existing_config_id_fkey"
            columns: ["existing_config_id"]
            isOneToOne: false
            referencedRelation: "v_store_pack_lens"
            referencedColumns: ["pack_config_id"]
          },
        ]
      }
      paid_time_off_overrides: {
        Row: {
          action: string
          created_at: string
          employee_id: string
          id: string
          ineligible_dates: string[]
          location_id: string | null
          on_behalf: boolean
          overridden_by: string
          reason: string
          request_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          employee_id: string
          id?: string
          ineligible_dates?: string[]
          location_id?: string | null
          on_behalf?: boolean
          overridden_by: string
          reason: string
          request_id: string
        }
        Update: {
          action?: string
          created_at?: string
          employee_id?: string
          id?: string
          ineligible_dates?: string[]
          location_id?: string | null
          on_behalf?: boolean
          overridden_by?: string
          reason?: string
          request_id?: string
        }
        Relationships: []
      }
      pay_periods: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          created_at: string
          end_date: string
          id: string
          location_id: string | null
          start_date: string
          status: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          end_date: string
          id?: string
          location_id?: string | null
          start_date: string
          status?: string
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          end_date?: string
          id?: string
          location_id?: string | null
          start_date?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "pay_periods_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_periods_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      performance_review_items: {
        Row: {
          created_at: string
          description: string | null
          display_order: number
          id: string
          is_active: boolean
          location_id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          display_order?: number
          id?: string
          is_active?: boolean
          location_id: string
          name: string
        }
        Update: {
          created_at?: string
          description?: string | null
          display_order?: number
          id?: string
          is_active?: boolean
          location_id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "performance_review_items_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      performance_review_ratings: {
        Row: {
          created_at: string
          id: string
          image_urls: Json | null
          images: Json | null
          item_id: string
          notes: string | null
          photo_urls: Json | null
          rating: number
          review_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_urls?: Json | null
          images?: Json | null
          item_id: string
          notes?: string | null
          photo_urls?: Json | null
          rating: number
          review_id: string
        }
        Update: {
          created_at?: string
          id?: string
          image_urls?: Json | null
          images?: Json | null
          item_id?: string
          notes?: string | null
          photo_urls?: Json | null
          rating?: number
          review_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "performance_review_ratings_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "performance_review_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "performance_review_ratings_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "performance_reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      performance_reviews: {
        Row: {
          created_at: string
          created_by: string
          employee_id: string
          follow_up_notes: string | null
          id: string
          location_id: string
          next_review_event_id: string | null
          next_review_scheduled_at: string | null
          review_period_end: string | null
          review_period_start: string | null
          schedule_event_id: string | null
          signature_url: string | null
          signed_at: string | null
          task_id: string | null
          updated_at: string
          viewed_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          employee_id: string
          follow_up_notes?: string | null
          id?: string
          location_id: string
          next_review_event_id?: string | null
          next_review_scheduled_at?: string | null
          review_period_end?: string | null
          review_period_start?: string | null
          schedule_event_id?: string | null
          signature_url?: string | null
          signed_at?: string | null
          task_id?: string | null
          updated_at?: string
          viewed_at?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          employee_id?: string
          follow_up_notes?: string | null
          id?: string
          location_id?: string
          next_review_event_id?: string | null
          next_review_scheduled_at?: string | null
          review_period_end?: string | null
          review_period_start?: string | null
          schedule_event_id?: string | null
          signature_url?: string | null
          signed_at?: string | null
          task_id?: string | null
          updated_at?: string
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "performance_reviews_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "performance_reviews_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "performance_reviews_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "performance_reviews_schedule_event_id_fkey"
            columns: ["schedule_event_id"]
            isOneToOne: false
            referencedRelation: "schedule_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "performance_reviews_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "temporary_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      pfg_bid_items: {
        Row: {
          brand_name: string | null
          category: string | null
          created_at: string
          description: string
          id: string
          item_number: string
          last_seen_at: string
          location_id: string
          pack_size: string | null
          unit_price: number | null
        }
        ComputedFields: never
        Insert: {
          brand_name?: string | null
          category?: string | null
          created_at?: string
          description?: string
          id?: string
          item_number: string
          last_seen_at?: string
          location_id: string
          pack_size?: string | null
          unit_price?: number | null
        }
        Update: {
          brand_name?: string | null
          category?: string | null
          created_at?: string
          description?: string
          id?: string
          item_number?: string
          last_seen_at?: string
          location_id?: string
          pack_size?: string | null
          unit_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pfg_bid_items_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      pfg_invoices: {
        Row: {
          created_at: string
          customer_number: string | null
          delivery_date: string | null
          due_date: string | null
          freight: number | null
          has_novel_skus: boolean
          id: string
          invoice_date: string | null
          invoice_header_key: string | null
          invoice_number: string
          items: NonNullable<Json>
          location_id: string
          novel_sku_count: number
          operation_company_number: string | null
          pfg_delivery_id: string | null
          raw_data: Json | null
          status: string | null
          subtotal: number | null
          tax: number | null
          total_amount: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_number?: string | null
          delivery_date?: string | null
          due_date?: string | null
          freight?: number | null
          has_novel_skus?: boolean
          id?: string
          invoice_date?: string | null
          invoice_header_key?: string | null
          invoice_number: string
          items?: NonNullable<Json>
          location_id: string
          novel_sku_count?: number
          operation_company_number?: string | null
          pfg_delivery_id?: string | null
          raw_data?: Json | null
          status?: string | null
          subtotal?: number | null
          tax?: number | null
          total_amount?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_number?: string | null
          delivery_date?: string | null
          due_date?: string | null
          freight?: number | null
          has_novel_skus?: boolean
          id?: string
          invoice_date?: string | null
          invoice_header_key?: string | null
          invoice_number?: string
          items?: NonNullable<Json>
          location_id?: string
          novel_sku_count?: number
          operation_company_number?: string | null
          pfg_delivery_id?: string | null
          raw_data?: Json | null
          status?: string | null
          subtotal?: number | null
          tax?: number | null
          total_amount?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pfg_invoices_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pfg_invoices_pfg_delivery_id_fkey"
            columns: ["pfg_delivery_id"]
            isOneToOne: false
            referencedRelation: "pfg_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      pfg_orders: {
        Row: {
          bound_to_count_id: string | null
          created_at: string
          delivery_date: string | null
          detail_error: string | null
          id: string
          items: Json | null
          location_id: string
          order_date: string
          order_number: string | null
          pfg_order_id: string
          raw_data: Json | null
          source_delivery_key: string | null
          status: string | null
          total_amount: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bound_to_count_id?: string | null
          created_at?: string
          delivery_date?: string | null
          detail_error?: string | null
          id?: string
          items?: Json | null
          location_id: string
          order_date: string
          order_number?: string | null
          pfg_order_id: string
          raw_data?: Json | null
          source_delivery_key?: string | null
          status?: string | null
          total_amount?: number | null
          updated_at?: string
        }
        Update: {
          bound_to_count_id?: string | null
          created_at?: string
          delivery_date?: string | null
          detail_error?: string | null
          id?: string
          items?: Json | null
          location_id?: string
          order_date?: string
          order_number?: string | null
          pfg_order_id?: string
          raw_data?: Json | null
          source_delivery_key?: string | null
          status?: string | null
          total_amount?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pfg_orders_bound_to_count_id_fkey"
            columns: ["bound_to_count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pfg_orders_bound_to_count_id_fkey"
            columns: ["bound_to_count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts_live"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pfg_orders_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      pfg_refresh_audit: {
        Row: {
          b2c_error_code: string | null
          b2c_error_message: string | null
          caller_action: string | null
          created_at: string
          duration_ms: number | null
          handler: string
          id: string
          integration_id: string
          location_id: string | null
          new_token_prefix: string | null
          old_token_prefix: string | null
          outcome: string
        }
        ComputedFields: never
        Insert: {
          b2c_error_code?: string | null
          b2c_error_message?: string | null
          caller_action?: string | null
          created_at?: string
          duration_ms?: number | null
          handler: string
          id?: string
          integration_id: string
          location_id?: string | null
          new_token_prefix?: string | null
          old_token_prefix?: string | null
          outcome: string
        }
        Update: {
          b2c_error_code?: string | null
          b2c_error_message?: string | null
          caller_action?: string | null
          created_at?: string
          duration_ms?: number | null
          handler?: string
          id?: string
          integration_id?: string
          location_id?: string | null
          new_token_prefix?: string | null
          old_token_prefix?: string | null
          outcome?: string
        }
        Relationships: []
      }
      pin_pending_audit: {
        Row: {
          action: string
          actor_user_id: string
          created_at: string
          id: string
          target_user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_user_id: string
          created_at?: string
          id?: string
          target_user_id: string
        }
        Update: {
          action?: string
          actor_user_id?: string
          created_at?: string
          id?: string
          target_user_id?: string
        }
        Relationships: []
      }
      pin_reveal_log: {
        Row: {
          created_at: string
          id: string
          outcome: string
          target_user_id: string
          viewer_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          outcome: string
          target_user_id: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          id?: string
          outcome?: string
          target_user_id?: string
          viewer_id?: string
        }
        Relationships: []
      }
      pkga_backup_functions: {
        Row: {
          definition: string
          grants: string | null
          identity_args: string | null
          name: string
          saved_at: string
        }
        ComputedFields: never
        Insert: {
          definition: string
          grants?: string | null
          identity_args?: string | null
          name: string
          saved_at?: string
        }
        Update: {
          definition?: string
          grants?: string | null
          identity_args?: string | null
          name?: string
          saved_at?: string
        }
        Relationships: []
      }
      pkga_backup_integrations: {
        Row: {
          credentials_md5: string | null
          credentials_without_pull_labor_md5: string | null
          id: string
          integration_type: string | null
          location_id: string | null
          pull_labor_key_exists: boolean | null
          pull_labor_value: string | null
          saved_at: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          credentials_md5?: string | null
          credentials_without_pull_labor_md5?: string | null
          id: string
          integration_type?: string | null
          location_id?: string | null
          pull_labor_key_exists?: boolean | null
          pull_labor_value?: string | null
          saved_at?: string
          updated_at?: string | null
        }
        Update: {
          credentials_md5?: string | null
          credentials_without_pull_labor_md5?: string | null
          id?: string
          integration_type?: string | null
          location_id?: string | null
          pull_labor_key_exists?: boolean | null
          pull_labor_value?: string | null
          saved_at?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      pkga_backup_policies: {
        Row: {
          check_expr: string | null
          cmd: string | null
          polname: string | null
          roles: string | null
          saved_at: string
          tablename: string | null
          using_expr: string | null
        }
        ComputedFields: never
        Insert: {
          check_expr?: string | null
          cmd?: string | null
          polname?: string | null
          roles?: string | null
          saved_at?: string
          tablename?: string | null
          using_expr?: string | null
        }
        Update: {
          check_expr?: string | null
          cmd?: string | null
          polname?: string | null
          roles?: string | null
          saved_at?: string
          tablename?: string | null
          using_expr?: string | null
        }
        Relationships: []
      }
      pkga_backup_rows: {
        Row: {
          location_id: string | null
          row_data: NonNullable<Json>
          row_id: string | null
          saved_at: string
          table_name: string | null
        }
        ComputedFields: never
        Insert: {
          location_id?: string | null
          row_data: NonNullable<Json>
          row_id?: string | null
          saved_at?: string
          table_name?: string | null
        }
        Update: {
          location_id?: string | null
          row_data?: NonNullable<Json>
          row_id?: string | null
          saved_at?: string
          table_name?: string | null
        }
        Relationships: []
      }
      pkgb_backup_cron: {
        Row: {
          command: string | null
          jobid: number | null
          jobname: string | null
          schedule: string | null
        }
        ComputedFields: never
        Insert: {
          command?: string | null
          jobid?: number | null
          jobname?: string | null
          schedule?: string | null
        }
        Update: {
          command?: string | null
          jobid?: number | null
          jobname?: string | null
          schedule?: string | null
        }
        Relationships: []
      }
      pkgb_backup_functions: {
        Row: {
          def: string | null
          exec_roles: string[] | null
          fn: string | null
        }
        ComputedFields: never
        Insert: {
          def?: string | null
          exec_roles?: string[] | null
          fn?: string | null
        }
        Update: {
          def?: string | null
          exec_roles?: string[] | null
          fn?: string | null
        }
        Relationships: []
      }
      pkgb_backup_grants: {
        Row: {
          p: string | null
          r: string | null
          t: string | null
        }
        ComputedFields: never
        Insert: {
          p?: string | null
          r?: string | null
          t?: string | null
        }
        Update: {
          p?: string | null
          r?: string | null
          t?: string | null
        }
        Relationships: []
      }
      pkgb_backup_policies: {
        Row: {
          cmd: string | null
          permissive: string | null
          policyname: unknown
          qual: string | null
          roles: string[] | null
          schemaname: unknown
          tablename: unknown
          with_check: string | null
        }
        ComputedFields: never
        Insert: {
          cmd?: string | null
          permissive?: string | null
          policyname?: unknown
          qual?: string | null
          roles?: string[] | null
          schemaname?: unknown
          tablename?: unknown
          with_check?: string | null
        }
        Update: {
          cmd?: string | null
          permissive?: string | null
          policyname?: unknown
          qual?: string | null
          roles?: string[] | null
          schemaname?: unknown
          tablename?: unknown
          with_check?: string | null
        }
        Relationships: []
      }
      pkgb_est_before: {
        Row: {
          est: string | null
          id: string | null
        }
        ComputedFields: never
        Insert: {
          est?: string | null
          id?: string | null
        }
        Update: {
          est?: string | null
          id?: string | null
        }
        Relationships: []
      }
      pkgc_backup_functions: {
        Row: {
          captured_at: string | null
          definition: string | null
          md5: string | null
          proacl: string | null
          signature: string | null
        }
        ComputedFields: never
        Insert: {
          captured_at?: string | null
          definition?: string | null
          md5?: string | null
          proacl?: string | null
          signature?: string | null
        }
        Update: {
          captured_at?: string | null
          definition?: string | null
          md5?: string | null
          proacl?: string | null
          signature?: string | null
        }
        Relationships: []
      }
      pkgc_backup_labor_samples: {
        Row: {
          d: string | null
          location_id: string | null
          store_labor: Json | null
          user_totals: Json | null
        }
        ComputedFields: never
        Insert: {
          d?: string | null
          location_id?: string | null
          store_labor?: Json | null
          user_totals?: Json | null
        }
        Update: {
          d?: string | null
          location_id?: string | null
          store_labor?: Json | null
          user_totals?: Json | null
        }
        Relationships: []
      }
      pkgc_backup_sales_cache: {
        Row: {
          hourly_data: Json | null
          location_id: string | null
          net_sales: number | null
          pace_adjusted_projection: number | null
          sale_date: string | null
          yoy_hourly_data: Json | null
          yoy_net_sales: number | null
          yoy_sale_date: string | null
        }
        ComputedFields: never
        Insert: {
          hourly_data?: Json | null
          location_id?: string | null
          net_sales?: number | null
          pace_adjusted_projection?: number | null
          sale_date?: string | null
          yoy_hourly_data?: Json | null
          yoy_net_sales?: number | null
          yoy_sale_date?: string | null
        }
        Update: {
          hourly_data?: Json | null
          location_id?: string | null
          net_sales?: number | null
          pace_adjusted_projection?: number | null
          sale_date?: string | null
          yoy_hourly_data?: Json | null
          yoy_net_sales?: number | null
          yoy_sale_date?: string | null
        }
        Relationships: []
      }
      plan_capabilities_lookup: {
        Row: {
          created_at: string
          description: string | null
          key: string
          label: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          key: string
          label: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          key?: string
          label?: string
          sort_order?: number
        }
        Relationships: []
      }
      plan_capability_grants: {
        Row: {
          capability_key: string
          plan_id: string
        }
        ComputedFields: never
        Insert: {
          capability_key: string
          plan_id: string
        }
        Update: {
          capability_key?: string
          plan_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_capability_grants_capability_key_fkey"
            columns: ["capability_key"]
            isOneToOne: false
            referencedRelation: "plan_capabilities_lookup"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "plan_capability_grants_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_catalogs: {
        Row: {
          brand_id: string | null
          created_at: string
          id: string
          is_active: boolean
          name: string
          organization_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          organization_id?: string | null
          updated_at?: string
        }
        Update: {
          brand_id?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_catalogs_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_catalogs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      plans: {
        Row: {
          badge_label: string | null
          badge_style: string | null
          catalog_id: string
          created_at: string
          currency: string
          description: string | null
          display_name: string
          feature_bullets: string[]
          icon_key: string | null
          id: string
          is_visible: boolean
          key: string
          price_cents: number
          sort_order: number
          stripe_price_id: string | null
          stripe_product_id: string | null
          tier_rank: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          badge_label?: string | null
          badge_style?: string | null
          catalog_id: string
          created_at?: string
          currency?: string
          description?: string | null
          display_name: string
          feature_bullets?: string[]
          icon_key?: string | null
          id?: string
          is_visible?: boolean
          key: string
          price_cents?: number
          sort_order?: number
          stripe_price_id?: string | null
          stripe_product_id?: string | null
          tier_rank?: number
          updated_at?: string
        }
        Update: {
          badge_label?: string | null
          badge_style?: string | null
          catalog_id?: string
          created_at?: string
          currency?: string
          description?: string | null
          display_name?: string
          feature_bullets?: string[]
          icon_key?: string | null
          id?: string
          is_visible?: boolean
          key?: string
          price_cents?: number
          sort_order?: number
          stripe_price_id?: string | null
          stripe_product_id?: string | null
          tier_rank?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "plans_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "plan_catalogs"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          all_locations_enabled: boolean
          app_version: string | null
          appears_on_schedule: boolean
          birthday: string | null
          created_at: string | null
          croo_cash_balance: number
          default_location_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          display_order: number | null
          email: string
          employee_pin: string | null
          first_login_at: string | null
          former_name: string | null
          full_name: string | null
          gender: string | null
          hourly_wage: number | null
          id: string
          invited_by: string | null
          is_active: boolean | null
          last_login_at: string | null
          max_weekly_hours: number | null
          min_weekly_hours: number | null
          nickname: string | null
          phone_number: string | null
          pin_pending: string | null
          pin_pending_plaintext: string | null
          pin_pending_set_at: string | null
          pin_pending_set_by: string | null
          profile_photo_url: string | null
          role: string | null
          ui_prefs: NonNullable<Json>
          updated_at: string | null
          weekly_availability: Json | null
        }
        ComputedFields: never
        Insert: {
          all_locations_enabled?: boolean
          app_version?: string | null
          appears_on_schedule?: boolean
          birthday?: string | null
          created_at?: string | null
          croo_cash_balance?: number
          default_location_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          display_order?: number | null
          email: string
          employee_pin?: string | null
          first_login_at?: string | null
          former_name?: string | null
          full_name?: string | null
          gender?: string | null
          hourly_wage?: number | null
          id: string
          invited_by?: string | null
          is_active?: boolean | null
          last_login_at?: string | null
          max_weekly_hours?: number | null
          min_weekly_hours?: number | null
          nickname?: string | null
          phone_number?: string | null
          pin_pending?: string | null
          pin_pending_plaintext?: string | null
          pin_pending_set_at?: string | null
          pin_pending_set_by?: string | null
          profile_photo_url?: string | null
          role?: string | null
          ui_prefs?: NonNullable<Json>
          updated_at?: string | null
          weekly_availability?: Json | null
        }
        Update: {
          all_locations_enabled?: boolean
          app_version?: string | null
          appears_on_schedule?: boolean
          birthday?: string | null
          created_at?: string | null
          croo_cash_balance?: number
          default_location_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          display_order?: number | null
          email?: string
          employee_pin?: string | null
          first_login_at?: string | null
          former_name?: string | null
          full_name?: string | null
          gender?: string | null
          hourly_wage?: number | null
          id?: string
          invited_by?: string | null
          is_active?: boolean | null
          last_login_at?: string | null
          max_weekly_hours?: number | null
          min_weekly_hours?: number | null
          nickname?: string | null
          phone_number?: string | null
          pin_pending?: string | null
          pin_pending_plaintext?: string | null
          pin_pending_set_at?: string | null
          pin_pending_set_by?: string | null
          profile_photo_url?: string | null
          role?: string | null
          ui_prefs?: NonNullable<Json>
          updated_at?: string | null
          weekly_availability?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_default_location_id_fkey"
            columns: ["default_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      promo_tracker_locations: {
        Row: {
          location_id: string
          promo_id: string
        }
        ComputedFields: never
        Insert: {
          location_id: string
          promo_id: string
        }
        Update: {
          location_id?: string
          promo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promo_tracker_locations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promo_tracker_locations_promo_id_fkey"
            columns: ["promo_id"]
            isOneToOne: false
            referencedRelation: "promo_trackers"
            referencedColumns: ["id"]
          },
        ]
      }
      promo_tracker_wipe_backup_2026_10: {
        Row: {
          accent_color: string | null
          audience_roles: Database["public"]["Enums"]["app_role"][] | null
          authority_scope: string | null
          brand_id: string | null
          config: Json | null
          created_at: string | null
          created_by: string | null
          display_order: number | null
          hidden_for_user_ids: string[] | null
          id: string | null
          is_active: boolean | null
          location_id: string | null
          organization_id: string | null
          reference_id: string | null
          title: string | null
          updated_at: string | null
          widget_size: string | null
          widget_type: string | null
        }
        ComputedFields: never
        Insert: {
          accent_color?: string | null
          audience_roles?: Database["public"]["Enums"]["app_role"][] | null
          authority_scope?: string | null
          brand_id?: string | null
          config?: Json | null
          created_at?: string | null
          created_by?: string | null
          display_order?: number | null
          hidden_for_user_ids?: string[] | null
          id?: string | null
          is_active?: boolean | null
          location_id?: string | null
          organization_id?: string | null
          reference_id?: string | null
          title?: string | null
          updated_at?: string | null
          widget_size?: string | null
          widget_type?: string | null
        }
        Update: {
          accent_color?: string | null
          audience_roles?: Database["public"]["Enums"]["app_role"][] | null
          authority_scope?: string | null
          brand_id?: string | null
          config?: Json | null
          created_at?: string | null
          created_by?: string | null
          display_order?: number | null
          hidden_for_user_ids?: string[] | null
          id?: string | null
          is_active?: boolean | null
          location_id?: string | null
          organization_id?: string | null
          reference_id?: string | null
          title?: string | null
          updated_at?: string | null
          widget_size?: string | null
          widget_type?: string | null
        }
        Relationships: []
      }
      promo_trackers: {
        Row: {
          brand_id: string | null
          config: NonNullable<Json>
          created_at: string
          created_by: string
          ended_at: string | null
          ends_on: string
          id: string
          organization_id: string | null
          owner_type: string
          starts_on: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          config?: NonNullable<Json>
          created_at?: string
          created_by: string
          ended_at?: string | null
          ends_on: string
          id?: string
          organization_id?: string | null
          owner_type: string
          starts_on: string
          title: string
          updated_at?: string
        }
        Update: {
          brand_id?: string | null
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string
          ended_at?: string | null
          ends_on?: string
          id?: string
          organization_id?: string | null
          owner_type?: string
          starts_on?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "promo_trackers_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promo_trackers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      punch_clock_attempts: {
        Row: {
          attempt_time: string
          created_at: string
          guessed_user_ids: string[] | null
          guessed_user_names: string[] | null
          id: string
          location_id: string | null
          matched_user_id: string | null
          pin_entered: string | null
          success: boolean
        }
        ComputedFields: never
        Insert: {
          attempt_time?: string
          created_at?: string
          guessed_user_ids?: string[] | null
          guessed_user_names?: string[] | null
          id?: string
          location_id?: string | null
          matched_user_id?: string | null
          pin_entered?: string | null
          success?: boolean
        }
        Update: {
          attempt_time?: string
          created_at?: string
          guessed_user_ids?: string[] | null
          guessed_user_names?: string[] | null
          id?: string
          location_id?: string | null
          matched_user_id?: string | null
          pin_entered?: string | null
          success?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "punch_clock_attempts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "punch_clock_attempts_matched_user_id_fkey"
            columns: ["matched_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      punch_clock_devices: {
        Row: {
          auth_user_id: string
          created_by: string | null
          device_name: string
          device_secret_hash: string | null
          device_secret_issued_at: string | null
          id: string
          last_active_at: string
          last_reissue_at: string | null
          location_id: string
          organization_id: string
          paired_at: string
          reissue_count_in_window: number
          reissue_window_start: string | null
          revoked_at: string | null
          revoked_by: string | null
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          created_by?: string | null
          device_name: string
          device_secret_hash?: string | null
          device_secret_issued_at?: string | null
          id?: string
          last_active_at?: string
          last_reissue_at?: string | null
          location_id: string
          organization_id: string
          paired_at?: string
          reissue_count_in_window?: number
          reissue_window_start?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Update: {
          auth_user_id?: string
          created_by?: string | null
          device_name?: string
          device_secret_hash?: string | null
          device_secret_issued_at?: string | null
          id?: string
          last_active_at?: string
          last_reissue_at?: string | null
          location_id?: string
          organization_id?: string
          paired_at?: string
          reissue_count_in_window?: number
          reissue_window_start?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "punch_clock_devices_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "punch_clock_devices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      punch_clock_pairing_codes: {
        Row: {
          code: string
          created_at: string
          created_by: string
          device_name: string
          expires_at: string
          id: string
          location_id: string
          organization_id: string
          redeemed_at: string | null
          redeemed_device_id: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by: string
          device_name: string
          expires_at?: string
          id?: string
          location_id: string
          organization_id: string
          redeemed_at?: string | null
          redeemed_device_id?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string
          device_name?: string
          expires_at?: string
          id?: string
          location_id?: string
          organization_id?: string
          redeemed_at?: string | null
          redeemed_device_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "punch_clock_pairing_codes_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "punch_clock_pairing_codes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      punch_clock_templates: {
        Row: {
          background_url: string | null
          background_urls: Json | null
          created_at: string
          created_by: string | null
          end_at: string | null
          id: string
          is_active: boolean | null
          location_id: string
          name: string
          overlay_text: string | null
          overlay_texts: Json | null
          slide_duration: number | null
          start_at: string | null
          text_color: string | null
          text_position: string | null
          text_shadow: boolean | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          background_url?: string | null
          background_urls?: Json | null
          created_at?: string
          created_by?: string | null
          end_at?: string | null
          id?: string
          is_active?: boolean | null
          location_id: string
          name: string
          overlay_text?: string | null
          overlay_texts?: Json | null
          slide_duration?: number | null
          start_at?: string | null
          text_color?: string | null
          text_position?: string | null
          text_shadow?: boolean | null
          updated_at?: string
        }
        Update: {
          background_url?: string | null
          background_urls?: Json | null
          created_at?: string
          created_by?: string | null
          end_at?: string | null
          id?: string
          is_active?: boolean | null
          location_id?: string
          name?: string
          overlay_text?: string | null
          overlay_texts?: Json | null
          slide_duration?: number | null
          start_at?: string | null
          text_color?: string | null
          text_position?: string | null
          text_shadow?: boolean | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "punch_clock_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "punch_clock_templates_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      punch_pin_lockouts: {
        Row: {
          locked_until: string | null
          miss_count: number
          scope: string
          scope_id: string
          updated_at: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          locked_until?: string | null
          miss_count?: number
          scope: string
          scope_id: string
          updated_at?: string
          window_start?: string
        }
        Update: {
          locked_until?: string | null
          miss_count?: number
          scope?: string
          scope_id?: string
          updated_at?: string
          window_start?: string
        }
        Relationships: []
      }
      punch_pin_upgrade_tokens: {
        Row: {
          created_at: string
          device_id: string
          expires_at: string
          location_id: string
          token_hash: string
          tries: number
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_id: string
          expires_at: string
          location_id: string
          token_hash: string
          tries?: number
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          device_id?: string
          expires_at?: string
          location_id?: string
          token_hash?: string
          tries?: number
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      push_notification_tokens: {
        Row: {
          created_at: string
          id: string
          platform: string
          token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          platform: string
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          platform?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      qr_task_reports: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          created_at: string
          guest_note: string | null
          id: string
          location_id: string
          reported_at: string
          reporter_ip: string | null
          selected_issues: string[]
          task_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          created_at?: string
          guest_note?: string | null
          id?: string
          location_id: string
          reported_at?: string
          reporter_ip?: string | null
          selected_issues?: string[]
          task_id: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          created_at?: string
          guest_note?: string | null
          id?: string
          location_id?: string
          reported_at?: string
          reporter_ip?: string | null
          selected_issues?: string[]
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "qr_task_reports_acknowledged_by_fkey"
            columns: ["acknowledged_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qr_task_reports_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qr_task_reports_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "temporary_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      quick_task_templates: {
        Row: {
          accent_color: string
          alarm_end_time: string | null
          alarm_start_time: string | null
          assignment_type: string | null
          created_at: string
          created_by: string | null
          custom_times: string[] | null
          days_of_week: number[] | null
          default_duration: string | null
          default_roles: string[] | null
          description: string | null
          frequency_minutes: number | null
          frequency_type: string | null
          id: string
          is_qr_triggered: boolean | null
          location_id: string | null
          name: string
          notify_only_working: boolean | null
          push_enabled: boolean | null
          qr_allow_notes: boolean | null
          qr_issue_options: string[] | null
          qr_notify_punch_clock: boolean | null
          show_on_dashboard: boolean | null
          show_on_punch_clock: boolean | null
          subtasks: Json | null
          task_style: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accent_color?: string
          alarm_end_time?: string | null
          alarm_start_time?: string | null
          assignment_type?: string | null
          created_at?: string
          created_by?: string | null
          custom_times?: string[] | null
          days_of_week?: number[] | null
          default_duration?: string | null
          default_roles?: string[] | null
          description?: string | null
          frequency_minutes?: number | null
          frequency_type?: string | null
          id?: string
          is_qr_triggered?: boolean | null
          location_id?: string | null
          name: string
          notify_only_working?: boolean | null
          push_enabled?: boolean | null
          qr_allow_notes?: boolean | null
          qr_issue_options?: string[] | null
          qr_notify_punch_clock?: boolean | null
          show_on_dashboard?: boolean | null
          show_on_punch_clock?: boolean | null
          subtasks?: Json | null
          task_style?: string
          updated_at?: string
        }
        Update: {
          accent_color?: string
          alarm_end_time?: string | null
          alarm_start_time?: string | null
          assignment_type?: string | null
          created_at?: string
          created_by?: string | null
          custom_times?: string[] | null
          days_of_week?: number[] | null
          default_duration?: string | null
          default_roles?: string[] | null
          description?: string | null
          frequency_minutes?: number | null
          frequency_type?: string | null
          id?: string
          is_qr_triggered?: boolean | null
          location_id?: string | null
          name?: string
          notify_only_working?: boolean | null
          push_enabled?: boolean | null
          qr_allow_notes?: boolean | null
          qr_issue_options?: string[] | null
          qr_notify_punch_clock?: boolean | null
          show_on_dashboard?: boolean | null
          show_on_punch_clock?: boolean | null
          subtasks?: Json | null
          task_style?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quick_task_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_task_templates_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      read_and_sign_assignments: {
        Row: {
          assigned_at: string
          document_id: string
          employee_id: string
          id: string
          signature_url: string | null
          signed_at: string | null
          task_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          document_id: string
          employee_id: string
          id?: string
          signature_url?: string | null
          signed_at?: string | null
          task_id?: string | null
        }
        Update: {
          assigned_at?: string
          document_id?: string
          employee_id?: string
          id?: string
          signature_url?: string | null
          signed_at?: string | null
          task_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "read_and_sign_assignments_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "read_and_sign_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "read_and_sign_assignments_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "read_and_sign_assignments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "temporary_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      read_and_sign_documents: {
        Row: {
          attachment_name: string | null
          attachment_url: string | null
          attachments: Json | null
          created_at: string
          created_by: string
          id: string
          is_active: boolean
          list_style: string
          location_id: string
          revised_at: string | null
          revised_by: string | null
          revision_number: number
          scheduled_at: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attachment_name?: string | null
          attachment_url?: string | null
          attachments?: Json | null
          created_at?: string
          created_by: string
          id?: string
          is_active?: boolean
          list_style?: string
          location_id: string
          revised_at?: string | null
          revised_by?: string | null
          revision_number?: number
          scheduled_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          attachment_name?: string | null
          attachment_url?: string | null
          attachments?: Json | null
          created_at?: string
          created_by?: string
          id?: string
          is_active?: boolean
          list_style?: string
          location_id?: string
          revised_at?: string | null
          revised_by?: string | null
          revision_number?: number
          scheduled_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "read_and_sign_documents_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "read_and_sign_documents_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "read_and_sign_documents_revised_by_fkey"
            columns: ["revised_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      read_and_sign_item_checks: {
        Row: {
          assignment_id: string
          checked_at: string
          id: string
          item_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          checked_at?: string
          id?: string
          item_id: string
        }
        Update: {
          assignment_id?: string
          checked_at?: string
          id?: string
          item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "read_and_sign_item_checks_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "read_and_sign_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "read_and_sign_item_checks_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "read_and_sign_items"
            referencedColumns: ["id"]
          },
        ]
      }
      read_and_sign_items: {
        Row: {
          content: string
          created_at: string
          document_id: string
          id: string
          order_index: number
          parent_id: string | null
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          document_id: string
          id?: string
          order_index?: number
          parent_id?: string | null
        }
        Update: {
          content?: string
          created_at?: string
          document_id?: string
          id?: string
          order_index?: number
          parent_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "read_and_sign_items_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "read_and_sign_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "read_and_sign_items_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "read_and_sign_items"
            referencedColumns: ["id"]
          },
        ]
      }
      recipe_blueprint_ingredients: {
        Row: {
          blueprint_id: string
          created_at: string
          id: string
          ingredient_type: string
          quantity: number
          source_name: string | null
          sub_blueprint_id: string | null
          unit: string | null
          vendor_item_id: string | null
        }
        ComputedFields: never
        Insert: {
          blueprint_id: string
          created_at?: string
          id?: string
          ingredient_type?: string
          quantity: number
          source_name?: string | null
          sub_blueprint_id?: string | null
          unit?: string | null
          vendor_item_id?: string | null
        }
        Update: {
          blueprint_id?: string
          created_at?: string
          id?: string
          ingredient_type?: string
          quantity?: number
          source_name?: string | null
          sub_blueprint_id?: string | null
          unit?: string | null
          vendor_item_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recipe_blueprint_ingredients_blueprint_id_fkey"
            columns: ["blueprint_id"]
            isOneToOne: false
            referencedRelation: "recipe_blueprints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_blueprint_ingredients_sub_blueprint_id_fkey"
            columns: ["sub_blueprint_id"]
            isOneToOne: false
            referencedRelation: "recipe_blueprints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_blueprint_ingredients_vendor_item_id_fkey"
            columns: ["vendor_item_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      recipe_blueprints: {
        Row: {
          brand_id: string | null
          catalog_section: string | null
          category: string | null
          created_at: string
          id: string
          is_active: boolean
          is_countable: boolean
          location_id: string | null
          name: string
          produces_item_id: string | null
          r365_name: string | null
          recipe_type: Database["public"]["Enums"]["recipe_type_enum"] | null
          source: string | null
          updated_at: string
          yield_qty: number | null
          yield_unit: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          catalog_section?: string | null
          category?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          is_countable?: boolean
          location_id?: string | null
          name: string
          produces_item_id?: string | null
          r365_name?: string | null
          recipe_type?: Database["public"]["Enums"]["recipe_type_enum"] | null
          source?: string | null
          updated_at?: string
          yield_qty?: number | null
          yield_unit?: string | null
        }
        Update: {
          brand_id?: string | null
          catalog_section?: string | null
          category?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          is_countable?: boolean
          location_id?: string | null
          name?: string
          produces_item_id?: string | null
          r365_name?: string | null
          recipe_type?: Database["public"]["Enums"]["recipe_type_enum"] | null
          source?: string | null
          updated_at?: string
          yield_qty?: number | null
          yield_unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recipe_blueprints_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_blueprints_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_blueprints_produces_item_id_fkey"
            columns: ["produces_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
        ]
      }
      recipe_integrity_alerts: {
        Row: {
          brand_id: string | null
          created_at: string
          first_seen_at: string
          id: string
          ingredient_item_id: string
          ingredient_name: string
          last_seen_at: string
          location_id: string
          recipe_item_id: string
          recipe_name: string
          resolved_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          created_at?: string
          first_seen_at?: string
          id?: string
          ingredient_item_id: string
          ingredient_name: string
          last_seen_at?: string
          location_id: string
          recipe_item_id: string
          recipe_name: string
          resolved_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          brand_id?: string | null
          created_at?: string
          first_seen_at?: string
          id?: string
          ingredient_item_id?: string
          ingredient_name?: string
          last_seen_at?: string
          location_id?: string
          recipe_item_id?: string
          recipe_name?: string
          resolved_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "recipe_integrity_alerts_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_integrity_alerts_ingredient_item_id_fkey"
            columns: ["ingredient_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_integrity_alerts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_integrity_alerts_recipe_item_id_fkey"
            columns: ["recipe_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
        ]
      }
      rejection_email_templates: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          organization_id: string
          subject: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          subject: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          subject?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rejection_email_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      report_templates: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "report_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      role_dnd_settings: {
        Row: {
          enabled: boolean
          organization_id: string
          role: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          organization_id: string
          role: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          organization_id?: string
          role?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "role_dnd_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      role_notification_settings: {
        Row: {
          created_at: string
          enabled: boolean
          from_home: boolean
          id: string
          notification_label: string
          notification_type: string
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          from_home?: boolean
          id?: string
          notification_label: string
          notification_type: string
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          from_home?: boolean
          id?: string
          notification_label?: string
          notification_type?: string
          organization_id?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_notification_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      role_notification_settings_template: {
        Row: {
          created_at: string
          enabled: boolean
          from_home: boolean
          id: string
          notification_label: string
          notification_type: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          from_home?: boolean
          id?: string
          notification_label: string
          notification_type: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          from_home?: boolean
          id?: string
          notification_label?: string
          notification_type?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: []
      }
      role_permissions: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          organization_id: string
          permission_key: string
          permission_label: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          organization_id: string
          permission_key: string
          permission_label: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          organization_id?: string
          permission_key?: string
          permission_label?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      role_permissions_template: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          permission_key: string
          permission_label: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          permission_key: string
          permission_label: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          permission_key?: string
          permission_label?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: []
      }
      sales_aggregates: {
        Row: {
          aggregate_type: string
          avg_daily_sales: number | null
          created_at: string
          days_with_sales: number
          guest_count: number
          id: string
          location_id: string
          net_sales: number
          period_end: string
          period_start: string
          pizza_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          aggregate_type: string
          avg_daily_sales?: number | null
          created_at?: string
          days_with_sales?: number
          guest_count?: number
          id?: string
          location_id: string
          net_sales?: number
          period_end: string
          period_start: string
          pizza_count?: number
          updated_at?: string
        }
        Update: {
          aggregate_type?: string
          avg_daily_sales?: number | null
          created_at?: string
          days_with_sales?: number
          guest_count?: number
          id?: string
          location_id?: string
          net_sales?: number
          period_end?: string
          period_start?: string
          pizza_count?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_aggregates_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_cache: {
        Row: {
          avg_ticket: number | null
          check_count: number | null
          comp_amount: number | null
          comp_count: number | null
          created_at: string
          discount_amount: number | null
          external_event_id: string | null
          fetched_at: string
          flagged_no_sales: boolean | null
          gross_basis: string | null
          gross_sales: number | null
          guest_count: number
          hourly_data: Json | null
          id: string
          initial_projection: number | null
          living_projection: number | null
          location_id: string
          net_sales: number
          override_at: string | null
          override_by: string | null
          override_excluded_dates: Json | null
          override_projection: number | null
          pace_adjusted_projection: number | null
          pace_calculated_at: string | null
          pace_month_projection: number | null
          pace_week_projection: number | null
          payments_data: Json | null
          pizza_count: number
          pos_source: string
          product_mix: Json | null
          projected_sales: number | null
          promo_amount: number | null
          promo_count: number | null
          refund_amount: number | null
          sale_date: string
          tips_amount: number | null
          validation_attempts: number | null
          validation_status: string | null
          void_amount: number | null
          void_count: number | null
          yoy_hourly_data: Json | null
          yoy_net_sales: number | null
          yoy_sale_date: string | null
        }
        ComputedFields: never
        Insert: {
          avg_ticket?: number | null
          check_count?: number | null
          comp_amount?: number | null
          comp_count?: number | null
          created_at?: string
          discount_amount?: number | null
          external_event_id?: string | null
          fetched_at?: string
          flagged_no_sales?: boolean | null
          gross_basis?: string | null
          gross_sales?: number | null
          guest_count?: number
          hourly_data?: Json | null
          id?: string
          initial_projection?: number | null
          living_projection?: number | null
          location_id: string
          net_sales?: number
          override_at?: string | null
          override_by?: string | null
          override_excluded_dates?: Json | null
          override_projection?: number | null
          pace_adjusted_projection?: number | null
          pace_calculated_at?: string | null
          pace_month_projection?: number | null
          pace_week_projection?: number | null
          payments_data?: Json | null
          pizza_count?: number
          pos_source?: string
          product_mix?: Json | null
          projected_sales?: number | null
          promo_amount?: number | null
          promo_count?: number | null
          refund_amount?: number | null
          sale_date: string
          tips_amount?: number | null
          validation_attempts?: number | null
          validation_status?: string | null
          void_amount?: number | null
          void_count?: number | null
          yoy_hourly_data?: Json | null
          yoy_net_sales?: number | null
          yoy_sale_date?: string | null
        }
        Update: {
          avg_ticket?: number | null
          check_count?: number | null
          comp_amount?: number | null
          comp_count?: number | null
          created_at?: string
          discount_amount?: number | null
          external_event_id?: string | null
          fetched_at?: string
          flagged_no_sales?: boolean | null
          gross_basis?: string | null
          gross_sales?: number | null
          guest_count?: number
          hourly_data?: Json | null
          id?: string
          initial_projection?: number | null
          living_projection?: number | null
          location_id?: string
          net_sales?: number
          override_at?: string | null
          override_by?: string | null
          override_excluded_dates?: Json | null
          override_projection?: number | null
          pace_adjusted_projection?: number | null
          pace_calculated_at?: string | null
          pace_month_projection?: number | null
          pace_week_projection?: number | null
          payments_data?: Json | null
          pizza_count?: number
          pos_source?: string
          product_mix?: Json | null
          projected_sales?: number | null
          promo_amount?: number | null
          promo_count?: number | null
          refund_amount?: number | null
          sale_date?: string
          tips_amount?: number | null
          validation_attempts?: number | null
          validation_status?: string | null
          void_amount?: number | null
          void_count?: number | null
          yoy_hourly_data?: Json | null
          yoy_net_sales?: number | null
          yoy_sale_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_cache_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_goal_cutover_backup_20261101: {
        Row: {
          backed_up_at: string
          initial_projection: number | null
          living_projection: number | null
          location_id: string
          override_at: string | null
          override_by: string | null
          override_projection: number | null
          projected_sales: number | null
          sale_date: string
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string
          initial_projection?: number | null
          living_projection?: number | null
          location_id: string
          override_at?: string | null
          override_by?: string | null
          override_projection?: number | null
          projected_sales?: number | null
          sale_date: string
        }
        Update: {
          backed_up_at?: string
          initial_projection?: number | null
          living_projection?: number | null
          location_id?: string
          override_at?: string | null
          override_by?: string | null
          override_projection?: number | null
          projected_sales?: number | null
          sale_date?: string
        }
        Relationships: []
      }
      sales_goal_legacy_backup_20261101: {
        Row: {
          backed_up_at: string
          initial_projection: number | null
          living_projection: number | null
          location_id: string
          override_projection: number | null
          projected_sales: number | null
          sale_date: string
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string
          initial_projection?: number | null
          living_projection?: number | null
          location_id: string
          override_projection?: number | null
          projected_sales?: number | null
          sale_date: string
        }
        Update: {
          backed_up_at?: string
          initial_projection?: number | null
          living_projection?: number | null
          location_id?: string
          override_projection?: number | null
          projected_sales?: number | null
          sale_date?: string
        }
        Relationships: []
      }
      sales_goal_override_log: {
        Row: {
          action: string
          changed_at: string
          changed_by: string | null
          changed_by_role: string | null
          id: string
          living_at_change: number | null
          location_id: string
          new_value: number | null
          old_value: number | null
          planning_value: number | null
          reason: string | null
          sale_date: string
          source: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          changed_at?: string
          changed_by?: string | null
          changed_by_role?: string | null
          id?: string
          living_at_change?: number | null
          location_id: string
          new_value?: number | null
          old_value?: number | null
          planning_value?: number | null
          reason?: string | null
          sale_date: string
          source?: string | null
        }
        Update: {
          action?: string
          changed_at?: string
          changed_by?: string | null
          changed_by_role?: string | null
          id?: string
          living_at_change?: number | null
          location_id?: string
          new_value?: number | null
          old_value?: number | null
          planning_value?: number | null
          reason?: string | null
          sale_date?: string
          source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_goal_override_log_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      sandbox_active_fix: {
        Row: {
          bug_description: string
          created_at: string
          deployed_at: string | null
          id: string
          last_viewed_at: string | null
          requested_at: string
          sandbox_count_id: string
          sandbox_owner: string
          source_count_id: string
          source_count_label: string | null
          source_location_id: string
          source_location_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bug_description: string
          created_at?: string
          deployed_at?: string | null
          id?: string
          last_viewed_at?: string | null
          requested_at?: string
          sandbox_count_id: string
          sandbox_owner: string
          source_count_id: string
          source_count_label?: string | null
          source_location_id: string
          source_location_name?: string | null
          updated_at?: string
        }
        Update: {
          bug_description?: string
          created_at?: string
          deployed_at?: string | null
          id?: string
          last_viewed_at?: string | null
          requested_at?: string
          sandbox_count_id?: string
          sandbox_owner?: string
          source_count_id?: string
          source_count_label?: string | null
          source_location_id?: string
          source_location_name?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      sandbox_item_flags: {
        Row: {
          count_id: string
          created_at: string
          created_by: string | null
          id: string
          inventory_item_id: string
          note: string
          sandbox_owner: string
          tag: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          count_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          inventory_item_id: string
          note?: string
          sandbox_owner: string
          tag?: string
          updated_at?: string
        }
        Update: {
          count_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          inventory_item_id?: string
          note?: string
          sandbox_owner?: string
          tag?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sandbox_item_flags_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sandbox_item_flags_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts_live"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sandbox_item_flags_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_change_log: {
        Row: {
          batch_id: string | null
          change_type: string
          changed_by: string | null
          created_at: string
          id: string
          is_draft: boolean
          new_shift_data: Json | null
          note: string | null
          old_shift_data: Json | null
          reverts_log_id: string | null
          schedule_id: string
          shift_id: string | null
          source: string
          undone_at: string | null
          undone_by: string | null
          user_id: string | null
          week_live: boolean
          _shift_change_desc: string | null
        }
        ComputedFields: "_shift_change_desc"
        Insert: {
          batch_id?: string | null
          change_type: string
          changed_by?: string | null
          created_at?: string
          id?: string
          is_draft?: boolean
          new_shift_data?: Json | null
          note?: string | null
          old_shift_data?: Json | null
          reverts_log_id?: string | null
          schedule_id: string
          shift_id?: string | null
          source?: string
          undone_at?: string | null
          undone_by?: string | null
          user_id?: string | null
          week_live?: boolean
        }
        Update: {
          batch_id?: string | null
          change_type?: string
          changed_by?: string | null
          created_at?: string
          id?: string
          is_draft?: boolean
          new_shift_data?: Json | null
          note?: string | null
          old_shift_data?: Json | null
          reverts_log_id?: string | null
          schedule_id?: string
          shift_id?: string | null
          source?: string
          undone_at?: string | null
          undone_by?: string | null
          user_id?: string | null
          week_live?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "schedule_change_log_reverts_log_id_fkey"
            columns: ["reverts_log_id"]
            isOneToOne: false
            referencedRelation: "schedule_change_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_change_log_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_change_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_events: {
        Row: {
          category_id: string | null
          created_at: string | null
          day_of_week: number
          days_of_week: number[] | null
          event_date: string | null
          event_end_time: string | null
          event_name: string
          event_time: string
          id: string
          is_daily_task: boolean
          is_meeting: boolean
          is_recurring: boolean
          location_id: string | null
          notes: string | null
          schedule_id: string | null
          tagged_roles: Json | null
          visible_to_roles: string[] | null
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          created_at?: string | null
          day_of_week: number
          days_of_week?: number[] | null
          event_date?: string | null
          event_end_time?: string | null
          event_name: string
          event_time: string
          id?: string
          is_daily_task?: boolean
          is_meeting?: boolean
          is_recurring?: boolean
          location_id?: string | null
          notes?: string | null
          schedule_id?: string | null
          tagged_roles?: Json | null
          visible_to_roles?: string[] | null
        }
        Update: {
          category_id?: string | null
          created_at?: string | null
          day_of_week?: number
          days_of_week?: number[] | null
          event_date?: string | null
          event_end_time?: string | null
          event_name?: string
          event_time?: string
          id?: string
          is_daily_task?: boolean
          is_meeting?: boolean
          is_recurring?: boolean
          location_id?: string | null
          notes?: string | null
          schedule_id?: string | null
          tagged_roles?: Json | null
          visible_to_roles?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "schedule_events_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "event_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_events_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_events_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedules"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_projected_sales: {
        Row: {
          created_at: string
          day_of_week: number
          id: string
          projected_sales: number
          schedule_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day_of_week: number
          id?: string
          projected_sales?: number
          schedule_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          day_of_week?: number
          id?: string
          projected_sales?: number
          schedule_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedule_projected_sales_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedules"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_shifts: {
        Row: {
          breaks: NonNullable<Json>
          created_at: string | null
          day_of_week: number
          end_time: string
          id: string
          is_coverage_only: boolean
          is_phantom: boolean
          is_time_off: boolean | null
          original_end_time: string | null
          schedule_id: string | null
          shift_date: string
          start_time: string
          station_id: string | null
          template_id: string | null
          user_id: string | null
          was_trimmed: boolean | null
        }
        ComputedFields: never
        Insert: {
          breaks?: NonNullable<Json>
          created_at?: string | null
          day_of_week: number
          end_time: string
          id?: string
          is_coverage_only?: boolean
          is_phantom?: boolean
          is_time_off?: boolean | null
          original_end_time?: string | null
          schedule_id?: string | null
          shift_date: string
          start_time: string
          station_id?: string | null
          template_id?: string | null
          user_id?: string | null
          was_trimmed?: boolean | null
        }
        Update: {
          breaks?: NonNullable<Json>
          created_at?: string | null
          day_of_week?: number
          end_time?: string
          id?: string
          is_coverage_only?: boolean
          is_phantom?: boolean
          is_time_off?: boolean | null
          original_end_time?: string | null
          schedule_id?: string | null
          shift_date?: string
          start_time?: string
          station_id?: string | null
          template_id?: string | null
          user_id?: string | null
          was_trimmed?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_shifts_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_shifts_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "location_stations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_shifts_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "shift_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      schedules: {
        Row: {
          approval_decided_at: string | null
          approval_decided_by: string | null
          approval_message: string | null
          approval_requested_at: string | null
          approval_requested_by: string | null
          approval_status: string | null
          created_at: string | null
          created_by: string | null
          id: string
          is_published: boolean | null
          last_status_action: string | null
          last_status_changed_at: string | null
          last_status_changed_by: string | null
          location_id: string
          original_published_at: string | null
          original_published_by: string | null
          original_replace_on_next_post: boolean
          original_shifts_snapshot: Json | null
          published_shifts_snapshot: Json | null
          published_snapshot: Json | null
          updated_at: string | null
          week_end_date: string
          week_start_date: string
          _schedule_decider_check: undefined | null
        }
        ComputedFields: "_schedule_decider_check"
        Insert: {
          approval_decided_at?: string | null
          approval_decided_by?: string | null
          approval_message?: string | null
          approval_requested_at?: string | null
          approval_requested_by?: string | null
          approval_status?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          is_published?: boolean | null
          last_status_action?: string | null
          last_status_changed_at?: string | null
          last_status_changed_by?: string | null
          location_id: string
          original_published_at?: string | null
          original_published_by?: string | null
          original_replace_on_next_post?: boolean
          original_shifts_snapshot?: Json | null
          published_shifts_snapshot?: Json | null
          published_snapshot?: Json | null
          updated_at?: string | null
          week_end_date: string
          week_start_date: string
        }
        Update: {
          approval_decided_at?: string | null
          approval_decided_by?: string | null
          approval_message?: string | null
          approval_requested_at?: string | null
          approval_requested_by?: string | null
          approval_status?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          is_published?: boolean | null
          last_status_action?: string | null
          last_status_changed_at?: string | null
          last_status_changed_by?: string | null
          location_id?: string
          original_published_at?: string | null
          original_published_by?: string | null
          original_replace_on_next_post?: boolean
          original_shifts_snapshot?: Json | null
          published_shifts_snapshot?: Json | null
          published_snapshot?: Json | null
          updated_at?: string | null
          week_end_date?: string
          week_start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedules_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_offer_claims: {
        Row: {
          created_at: string
          id: string
          shift_offer_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          shift_offer_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          shift_offer_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_offer_claims_shift_offer_id_fkey"
            columns: ["shift_offer_id"]
            isOneToOne: false
            referencedRelation: "shift_offers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_offer_claims_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_offer_direct_history: {
        Row: {
          action: string
          actor_is_manager: boolean
          actor_user_id: string | null
          created_at: string
          id: string
          offer_id: string
          to_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_is_manager?: boolean
          actor_user_id?: string | null
          created_at?: string
          id?: string
          offer_id: string
          to_user_id?: string | null
        }
        Update: {
          action?: string
          actor_is_manager?: boolean
          actor_user_id?: string | null
          created_at?: string
          id?: string
          offer_id?: string
          to_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shift_offer_direct_history_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_offer_direct_history_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "shift_offers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_offer_direct_history_to_user_id_fkey"
            columns: ["to_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_offers: {
        Row: {
          approved_at: string | null
          approved_by_user_id: string | null
          approved_via: string | null
          claimed_by_user_id: string | null
          created_at: string
          direct_action_by_user_id: string | null
          direct_action_role: string | null
          direct_seq: number
          direct_state: string | null
          id: string
          offer_target: string
          offered_by_user_id: string
          offered_to_user_id: string | null
          shift_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by_user_id?: string | null
          approved_via?: string | null
          claimed_by_user_id?: string | null
          created_at?: string
          direct_action_by_user_id?: string | null
          direct_action_role?: string | null
          direct_seq?: number
          direct_state?: string | null
          id?: string
          offer_target?: string
          offered_by_user_id: string
          offered_to_user_id?: string | null
          shift_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by_user_id?: string | null
          approved_via?: string | null
          claimed_by_user_id?: string | null
          created_at?: string
          direct_action_by_user_id?: string | null
          direct_action_role?: string | null
          direct_seq?: number
          direct_state?: string | null
          id?: string
          offer_target?: string
          offered_by_user_id?: string
          offered_to_user_id?: string | null
          shift_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_offers_approved_by_user_id_fkey"
            columns: ["approved_by_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_offers_claimed_by_user_id_fkey"
            columns: ["claimed_by_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_offers_direct_action_by_user_id_fkey"
            columns: ["direct_action_by_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_offers_offered_by_user_id_fkey"
            columns: ["offered_by_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_offers_offered_to_user_id_fkey"
            columns: ["offered_to_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_offers_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "scheduled_shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_reminder_log: {
        Row: {
          sent_at: string
          shift_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          sent_at?: string
          shift_id: string
          user_id: string
        }
        Update: {
          sent_at?: string
          shift_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_reminder_log_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: true
            referencedRelation: "scheduled_shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_templates: {
        Row: {
          allowed_roles: string[] | null
          breaks: NonNullable<Json>
          color: string | null
          created_at: string | null
          created_by: string | null
          days_of_week: number[] | null
          end_time: string
          id: string
          location_id: string | null
          position: string | null
          role: Database["public"]["Enums"]["app_role"]
          start_time: string
          station_id: string | null
          template_name: string
        }
        ComputedFields: never
        Insert: {
          allowed_roles?: string[] | null
          breaks?: NonNullable<Json>
          color?: string | null
          created_at?: string | null
          created_by?: string | null
          days_of_week?: number[] | null
          end_time: string
          id?: string
          location_id?: string | null
          position?: string | null
          role: Database["public"]["Enums"]["app_role"]
          start_time: string
          station_id?: string | null
          template_name: string
        }
        Update: {
          allowed_roles?: string[] | null
          breaks?: NonNullable<Json>
          color?: string | null
          created_at?: string | null
          created_by?: string | null
          days_of_week?: number[] | null
          end_time?: string
          id?: string
          location_id?: string | null
          position?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          start_time?: string
          station_id?: string | null
          template_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_templates_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_templates_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "location_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      snapshot_backfill_log: {
        Row: {
          count_id: string
          id: string
          item_id: string
          location_id: string | null
          new_baseline: number | null
          new_cost: number | null
          new_pack_qty: number | null
          new_quantity: number | null
          old_baseline: number | null
          old_cost: number | null
          old_pack_qty: number | null
          old_quantity: number | null
          run_at: string
          source: string
        }
        ComputedFields: never
        Insert: {
          count_id: string
          id?: string
          item_id: string
          location_id?: string | null
          new_baseline?: number | null
          new_cost?: number | null
          new_pack_qty?: number | null
          new_quantity?: number | null
          old_baseline?: number | null
          old_cost?: number | null
          old_pack_qty?: number | null
          old_quantity?: number | null
          run_at?: string
          source?: string
        }
        Update: {
          count_id?: string
          id?: string
          item_id?: string
          location_id?: string | null
          new_baseline?: number | null
          new_cost?: number | null
          new_pack_qty?: number | null
          new_quantity?: number | null
          old_baseline?: number | null
          old_cost?: number | null
          old_pack_qty?: number | null
          old_quantity?: number | null
          run_at?: string
          source?: string
        }
        Relationships: []
      }
      support_messages: {
        Row: {
          content: string | null
          created_at: string
          id: string
          image_url: string | null
          sender_id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          sender_id: string
          ticket_id: string
        }
        Update: {
          content?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          sender_id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          category: Database["public"]["Enums"]["support_ticket_category"]
          created_at: string
          description: string
          id: string
          is_system: boolean
          occurrence_time: string | null
          resolution_notes: string | null
          resolved_at: string | null
          resolved_by: string | null
          screenshot_url: string | null
          status: Database["public"]["Enums"]["support_ticket_status"]
          ticket_number: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category: Database["public"]["Enums"]["support_ticket_category"]
          created_at?: string
          description: string
          id?: string
          is_system?: boolean
          occurrence_time?: string | null
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          screenshot_url?: string | null
          status?: Database["public"]["Enums"]["support_ticket_status"]
          ticket_number?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          category?: Database["public"]["Enums"]["support_ticket_category"]
          created_at?: string
          description?: string
          id?: string
          is_system?: boolean
          occurrence_time?: string | null
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          screenshot_url?: string | null
          status?: Database["public"]["Enums"]["support_ticket_status"]
          ticket_number?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      system_admins: {
        Row: {
          granted_at: string
          granted_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by?: string | null
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      system_alert_receipts: {
        Row: {
          alert_id: string
          outcome: string
          seen_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_id: string
          outcome?: string
          seen_at?: string
          user_id?: string
        }
        Update: {
          alert_id?: string
          outcome?: string
          seen_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "system_alert_receipts_alert_id_fkey"
            columns: ["alert_id"]
            isOneToOne: false
            referencedRelation: "system_alerts"
            referencedColumns: ["id"]
          },
        ]
      }
      system_alerts: {
        Row: {
          action_kind: string
          action_label: string
          action_value: string | null
          audience: string
          body: string
          created_at: string
          created_by: string
          hero_media_path: string | null
          hero_media_type: string | null
          id: string
          kind: string
          location_ids: string[] | null
          min_role: string | null
          published_at: string | null
          scheduled_for: string | null
          status: string
          title: string
          video_url: string | null
        }
        ComputedFields: never
        Insert: {
          action_kind?: string
          action_label?: string
          action_value?: string | null
          audience?: string
          body?: string
          created_at?: string
          created_by?: string
          hero_media_path?: string | null
          hero_media_type?: string | null
          id?: string
          kind?: string
          location_ids?: string[] | null
          min_role?: string | null
          published_at?: string | null
          scheduled_for?: string | null
          status?: string
          title: string
          video_url?: string | null
        }
        Update: {
          action_kind?: string
          action_label?: string
          action_value?: string | null
          audience?: string
          body?: string
          created_at?: string
          created_by?: string
          hero_media_path?: string | null
          hero_media_type?: string | null
          id?: string
          kind?: string
          location_ids?: string[] | null
          min_role?: string | null
          published_at?: string | null
          scheduled_for?: string | null
          status?: string
          title?: string
          video_url?: string | null
        }
        Relationships: []
      }
      tablet_mode_audit_log: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: string
          location_id: string
          new_value: string | null
          old_value: string | null
          organization_id: string | null
          setting: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          location_id: string
          new_value?: string | null
          old_value?: string | null
          organization_id?: string | null
          setting?: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          location_id?: string
          new_value?: string | null
          old_value?: string | null
          organization_id?: string | null
          setting?: string
        }
        Relationships: []
      }
      tablet_session_attempts: {
        Row: {
          attempted_at: string
          device_id: string | null
          id: string
          location_id: string | null
          matched_user_id: string | null
          outcome: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          device_id?: string | null
          id?: string
          location_id?: string | null
          matched_user_id?: string | null
          outcome: string
        }
        Update: {
          attempted_at?: string
          device_id?: string | null
          id?: string
          location_id?: string | null
          matched_user_id?: string | null
          outcome?: string
        }
        Relationships: []
      }
      tablet_session_lockouts: {
        Row: {
          device_id: string
          location_id: string
          locked_until: string | null
          miss_count: number
          updated_at: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          device_id: string
          location_id: string
          locked_until?: string | null
          miss_count?: number
          updated_at?: string
          window_start?: string
        }
        Update: {
          device_id?: string
          location_id?: string
          locked_until?: string | null
          miss_count?: number
          updated_at?: string
          window_start?: string
        }
        Relationships: []
      }
      tablet_sessions: {
        Row: {
          auth_session_id: string | null
          created_at: string
          device_id: string
          end_reason: string | null
          ended_at: string | null
          expires_at: string
          id: string
          location_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth_session_id?: string | null
          created_at?: string
          device_id: string
          end_reason?: string | null
          ended_at?: string | null
          expires_at: string
          id?: string
          location_id: string
          user_id: string
        }
        Update: {
          auth_session_id?: string | null
          created_at?: string
          device_id?: string
          end_reason?: string | null
          ended_at?: string | null
          expires_at?: string
          id?: string
          location_id?: string
          user_id?: string
        }
        Relationships: []
      }
      task_subtask_completions: {
        Row: {
          completed_at: string
          completed_by: string
          completed_date: string
          id: string
          subtask_id: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          completed_by: string
          completed_date: string
          id?: string
          subtask_id: string
          task_id: string
        }
        Update: {
          completed_at?: string
          completed_by?: string
          completed_date?: string
          id?: string
          subtask_id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_subtask_completions_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_subtask_completions_subtask_id_fkey"
            columns: ["subtask_id"]
            isOneToOne: false
            referencedRelation: "temporary_task_subtasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_subtask_completions_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "temporary_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      temperature_read_issues: {
        Row: {
          created_at: string
          id: string
          image_url: string | null
          item_id: string | null
          location_id: string | null
          reads: Json | null
          reason: string
          saved_temperature: number | null
          submission_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_url?: string | null
          item_id?: string | null
          location_id?: string | null
          reads?: Json | null
          reason: string
          saved_temperature?: number | null
          submission_id?: string | null
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string | null
          item_id?: string | null
          location_id?: string | null
          reads?: Json | null
          reason?: string
          saved_temperature?: number | null
          submission_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      temporary_availability_blocks: {
        Row: {
          created_at: string
          created_by: string | null
          end_date: string
          id: string
          name: string
          start_date: string
          updated_at: string
          updated_by: string | null
          user_id: string
          weekly_windows: Json | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          end_date: string
          id?: string
          name: string
          start_date: string
          updated_at?: string
          updated_by?: string | null
          user_id: string
          weekly_windows?: Json | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          end_date?: string
          id?: string
          name?: string
          start_date?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string
          weekly_windows?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "temporary_availability_blocks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "temporary_availability_blocks_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "temporary_availability_blocks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      temporary_task_assignments: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"] | null
          task_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"] | null
          task_id: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"] | null
          task_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "temporary_task_assignments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "temporary_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "temporary_task_assignments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      temporary_task_subtasks: {
        Row: {
          completed_at: string | null
          completed_by: string | null
          created_at: string
          days_of_week: number[] | null
          id: string
          item_type: string
          order_index: number
          quantity: number | null
          response_image_url: string | null
          task_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          days_of_week?: number[] | null
          id?: string
          item_type?: string
          order_index?: number
          quantity?: number | null
          response_image_url?: string | null
          task_id: string
          title: string
        }
        Update: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          days_of_week?: number[] | null
          id?: string
          item_type?: string
          order_index?: number
          quantity?: number | null
          response_image_url?: string | null
          task_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "temporary_task_subtasks_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "temporary_task_subtasks_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "temporary_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      temporary_tasks: {
        Row: {
          accent_color: string | null
          alarm_end_time: string | null
          alarm_start_time: string | null
          audit_id: string | null
          audit_item_index: number | null
          audit_priority_level: string | null
          completed_at: string | null
          completed_by: string | null
          created_at: string
          created_by: string
          custom_times: string[] | null
          days_of_week: number[] | null
          description: string | null
          expires_at: string | null
          frequency_minutes: number | null
          frequency_type: string | null
          icon_name: string | null
          id: string
          is_active: boolean
          is_qr_triggered: boolean | null
          is_recurring: boolean
          last_triggered_at: string | null
          location_id: string
          notify_only_working: boolean
          push_enabled: boolean
          qr_allow_notes: boolean | null
          qr_code: string | null
          qr_issue_options: Json | null
          qr_notify_punch_clock: boolean | null
          schedule_id: string | null
          shareable: boolean
          show_on_dashboard: boolean
          show_on_punch_clock: boolean | null
          start_alert_pending: boolean
          start_alert_queued_at: string | null
          starts_at: string | null
          task_style: string
          title: string
          visibility_hours: number | null
          write_up_id: string | null
        }
        ComputedFields: never
        Insert: {
          accent_color?: string | null
          alarm_end_time?: string | null
          alarm_start_time?: string | null
          audit_id?: string | null
          audit_item_index?: number | null
          audit_priority_level?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by: string
          custom_times?: string[] | null
          days_of_week?: number[] | null
          description?: string | null
          expires_at?: string | null
          frequency_minutes?: number | null
          frequency_type?: string | null
          icon_name?: string | null
          id?: string
          is_active?: boolean
          is_qr_triggered?: boolean | null
          is_recurring?: boolean
          last_triggered_at?: string | null
          location_id: string
          notify_only_working?: boolean
          push_enabled?: boolean
          qr_allow_notes?: boolean | null
          qr_code?: string | null
          qr_issue_options?: Json | null
          qr_notify_punch_clock?: boolean | null
          schedule_id?: string | null
          shareable?: boolean
          show_on_dashboard?: boolean
          show_on_punch_clock?: boolean | null
          start_alert_pending?: boolean
          start_alert_queued_at?: string | null
          starts_at?: string | null
          task_style?: string
          title: string
          visibility_hours?: number | null
          write_up_id?: string | null
        }
        Update: {
          accent_color?: string | null
          alarm_end_time?: string | null
          alarm_start_time?: string | null
          audit_id?: string | null
          audit_item_index?: number | null
          audit_priority_level?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string
          custom_times?: string[] | null
          days_of_week?: number[] | null
          description?: string | null
          expires_at?: string | null
          frequency_minutes?: number | null
          frequency_type?: string | null
          icon_name?: string | null
          id?: string
          is_active?: boolean
          is_qr_triggered?: boolean | null
          is_recurring?: boolean
          last_triggered_at?: string | null
          location_id?: string
          notify_only_working?: boolean
          push_enabled?: boolean
          qr_allow_notes?: boolean | null
          qr_code?: string | null
          qr_issue_options?: Json | null
          qr_notify_punch_clock?: boolean | null
          schedule_id?: string | null
          shareable?: boolean
          show_on_dashboard?: boolean
          show_on_punch_clock?: boolean | null
          start_alert_pending?: boolean
          start_alert_queued_at?: string | null
          starts_at?: string | null
          task_style?: string
          title?: string
          visibility_hours?: number | null
          write_up_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "temporary_tasks_audit_id_fkey"
            columns: ["audit_id"]
            isOneToOne: false
            referencedRelation: "food_safety_audits"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "temporary_tasks_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "temporary_tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "temporary_tasks_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "temporary_tasks_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "temporary_tasks_write_up_id_fkey"
            columns: ["write_up_id"]
            isOneToOne: false
            referencedRelation: "employee_writeups"
            referencedColumns: ["id"]
          },
        ]
      }
      theo_action_log: {
        Row: {
          action: string
          created_at: string
          id: string
          location_id: string | null
          proposal: NonNullable<Json>
          record_id: string | null
          source: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          id?: string
          location_id?: string | null
          proposal?: NonNullable<Json>
          record_id?: string | null
          source?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: string
          location_id?: string | null
          proposal?: NonNullable<Json>
          record_id?: string | null
          source?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "theo_action_log_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      theo_ai_usage: {
        Row: {
          cold_start: boolean | null
          completion_tokens: number
          created_at: string
          id: string
          location_id: string | null
          model: string
          prompt_tokens: number
          round_count: number | null
          source: string
          t_pre_ai_ms: number | null
          t_round_ms: number[] | null
          t_total_ms: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          cold_start?: boolean | null
          completion_tokens?: number
          created_at?: string
          id?: string
          location_id?: string | null
          model: string
          prompt_tokens?: number
          round_count?: number | null
          source: string
          t_pre_ai_ms?: number | null
          t_round_ms?: number[] | null
          t_total_ms?: number | null
          user_id?: string | null
        }
        Update: {
          cold_start?: boolean | null
          completion_tokens?: number
          created_at?: string
          id?: string
          location_id?: string | null
          model?: string
          prompt_tokens?: number
          round_count?: number | null
          source?: string
          t_pre_ai_ms?: number | null
          t_round_ms?: number[] | null
          t_total_ms?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "theo_ai_usage_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      theo_chat_messages: {
        Row: {
          chat_date: string
          content: string
          created_at: string
          id: string
          location_id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chat_date?: string
          content: string
          created_at?: string
          id?: string
          location_id: string
          role: string
          user_id: string
        }
        Update: {
          chat_date?: string
          content?: string
          created_at?: string
          id?: string
          location_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "theo_chat_messages_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "theo_chat_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      theo_day_insights: {
        Row: {
          business_date: string
          generated_at: string
          insights: NonNullable<Json>
          location_id: string
        }
        ComputedFields: never
        Insert: {
          business_date: string
          generated_at?: string
          insights?: NonNullable<Json>
          location_id: string
        }
        Update: {
          business_date?: string
          generated_at?: string
          insights?: NonNullable<Json>
          location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "theo_day_insights_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      theo_helpful_feedback: {
        Row: {
          answer: string
          chat_date: string
          created_at: string
          id: string
          location_id: string | null
          message_index: number | null
          question: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer: string
          chat_date?: string
          created_at?: string
          id?: string
          location_id?: string | null
          message_index?: number | null
          question?: string | null
          user_id: string
        }
        Update: {
          answer?: string
          chat_date?: string
          created_at?: string
          id?: string
          location_id?: string | null
          message_index?: number | null
          question?: string | null
          user_id?: string
        }
        Relationships: []
      }
      theo_knowledge: {
        Row: {
          content: string
          created_at: string
          created_by: string | null
          embedding: string | null
          id: string
          location_id: string
          topic: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          created_by?: string | null
          embedding?: string | null
          id?: string
          location_id: string
          topic?: string
        }
        Update: {
          content?: string
          created_at?: string
          created_by?: string | null
          embedding?: string | null
          id?: string
          location_id?: string
          topic?: string
        }
        Relationships: [
          {
            foreignKeyName: "theo_knowledge_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "theo_knowledge_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      theo_read_state: {
        Row: {
          id: string
          last_read_at: string
          last_read_message_id: string | null
          location_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          last_read_at?: string
          last_read_message_id?: string | null
          location_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          id?: string
          last_read_at?: string
          last_read_message_id?: string | null
          location_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "theo_read_state_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "theo_read_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      theo_saved_comparisons: {
        Row: {
          created_at: string
          id: string
          pinned: boolean
          prompt: string
          sort_order: number
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          pinned?: boolean
          prompt: string
          sort_order?: number
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          pinned?: boolean
          prompt?: string
          sort_order?: number
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      theo_voice_openers: {
        Row: {
          created_at: string
          id: string
          location_id: string
          script: string
          window_key: string
          window_label: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          location_id: string
          script: string
          window_key: string
          window_label: string
        }
        Update: {
          created_at?: string
          id?: string
          location_id?: string
          script?: string
          window_key?: string
          window_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "theo_voice_openers_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      theo_voice_prefs: {
        Row: {
          updated_at: string
          user_id: string
          voice: string
        }
        ComputedFields: never
        Insert: {
          updated_at?: string
          user_id: string
          voice?: string
        }
        Update: {
          updated_at?: string
          user_id?: string
          voice?: string
        }
        Relationships: []
      }
      theo_voice_sessions: {
        Row: {
          ended_at: string | null
          id: string
          location_id: string
          opener_key: string | null
          questions: number
          seconds: number
          started_at: string
          tts_chars: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ended_at?: string | null
          id?: string
          location_id: string
          opener_key?: string | null
          questions?: number
          seconds?: number
          started_at?: string
          tts_chars?: number
          user_id: string
        }
        Update: {
          ended_at?: string | null
          id?: string
          location_id?: string
          opener_key?: string | null
          questions?: number
          seconds?: number
          started_at?: string
          tts_chars?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "theo_voice_sessions_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      time_off_request_decisions: {
        Row: {
          action: string
          decided_as_role: string | null
          decided_at: string
          decided_by: string | null
          decision_location_id: string | null
          from_status: string | null
          id: string
          request_id: string
          to_status: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          decided_as_role?: string | null
          decided_at?: string
          decided_by?: string | null
          decision_location_id?: string | null
          from_status?: string | null
          id?: string
          request_id: string
          to_status?: string | null
        }
        Update: {
          action?: string
          decided_as_role?: string | null
          decided_at?: string
          decided_by?: string | null
          decision_location_id?: string | null
          from_status?: string | null
          id?: string
          request_id?: string
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "time_off_request_decisions_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_off_request_decisions_decision_location_id_fkey"
            columns: ["decision_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_off_request_decisions_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "availability_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      time_punch_history: {
        Row: {
          action: string
          actor_id: string | null
          actor_source: string
          event_at: string
          id: string
          location_id: string | null
          new_break_type: string | null
          new_created_by: string | null
          new_is_auto_punched_out: boolean | null
          new_location_id: string | null
          new_notes: string | null
          new_punch_time: string | null
          new_punch_type: string | null
          new_shift_id: string | null
          new_user_id: string | null
          old_break_type: string | null
          old_created_at: string | null
          old_created_by: string | null
          old_edited_at: string | null
          old_edited_by: string | null
          old_is_auto_punched_out: boolean | null
          old_notes: string | null
          old_punch_time: string | null
          old_punch_type: string | null
          old_shift_id: string | null
          punch_id: string
          txid: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_source: string
          event_at?: string
          id?: string
          location_id?: string | null
          new_break_type?: string | null
          new_created_by?: string | null
          new_is_auto_punched_out?: boolean | null
          new_location_id?: string | null
          new_notes?: string | null
          new_punch_time?: string | null
          new_punch_type?: string | null
          new_shift_id?: string | null
          new_user_id?: string | null
          old_break_type?: string | null
          old_created_at?: string | null
          old_created_by?: string | null
          old_edited_at?: string | null
          old_edited_by?: string | null
          old_is_auto_punched_out?: boolean | null
          old_notes?: string | null
          old_punch_time?: string | null
          old_punch_type?: string | null
          old_shift_id?: string | null
          punch_id: string
          txid?: number
          user_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_source?: string
          event_at?: string
          id?: string
          location_id?: string | null
          new_break_type?: string | null
          new_created_by?: string | null
          new_is_auto_punched_out?: boolean | null
          new_location_id?: string | null
          new_notes?: string | null
          new_punch_time?: string | null
          new_punch_type?: string | null
          new_shift_id?: string | null
          new_user_id?: string | null
          old_break_type?: string | null
          old_created_at?: string | null
          old_created_by?: string | null
          old_edited_at?: string | null
          old_edited_by?: string | null
          old_is_auto_punched_out?: boolean | null
          old_notes?: string | null
          old_punch_time?: string | null
          old_punch_type?: string | null
          old_shift_id?: string | null
          punch_id?: string
          txid?: number
          user_id?: string
        }
        Relationships: []
      }
      time_punches: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          break_type: string | null
          created_at: string | null
          created_by: string | null
          edited_at: string | null
          edited_by: string | null
          has_break_violation: boolean
          has_extended_break: boolean
          has_overtime: boolean
          id: string
          is_auto_punched_out: boolean
          location_id: string | null
          notes: string | null
          punch_time: string
          punch_type: string
          shift_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          break_type?: string | null
          created_at?: string | null
          created_by?: string | null
          edited_at?: string | null
          edited_by?: string | null
          has_break_violation?: boolean
          has_extended_break?: boolean
          has_overtime?: boolean
          id?: string
          is_auto_punched_out?: boolean
          location_id?: string | null
          notes?: string | null
          punch_time?: string
          punch_type: string
          shift_id?: string | null
          user_id: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          break_type?: string | null
          created_at?: string | null
          created_by?: string | null
          edited_at?: string | null
          edited_by?: string | null
          has_break_violation?: boolean
          has_extended_break?: boolean
          has_overtime?: boolean
          id?: string
          is_auto_punched_out?: boolean
          location_id?: string | null
          notes?: string | null
          punch_time?: string
          punch_type?: string
          shift_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_punches_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_punches_edited_by_fkey"
            columns: ["edited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_punches_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_punches_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "scheduled_shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_punches_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tip_distributions: {
        Row: {
          created_at: string
          daily_tip_id: string
          distribution_type: string
          hours_worked: number
          id: string
          tip_amount: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          daily_tip_id: string
          distribution_type?: string
          hours_worked?: number
          id?: string
          tip_amount?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          daily_tip_id?: string
          distribution_type?: string
          hours_worked?: number
          id?: string
          tip_amount?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tip_distributions_daily_tip_id_fkey"
            columns: ["daily_tip_id"]
            isOneToOne: false
            referencedRelation: "daily_tips"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tip_distributions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      toast_employee_mappings: {
        Row: {
          created_at: string
          croo_user_id: string | null
          id: string
          location_id: string
          match_method: string
          toast_name: string | null
          toast_restaurant_user_id: string | null
          toast_user_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          croo_user_id?: string | null
          id?: string
          location_id: string
          match_method?: string
          toast_name?: string | null
          toast_restaurant_user_id?: string | null
          toast_user_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          croo_user_id?: string | null
          id?: string
          location_id?: string
          match_method?: string
          toast_name?: string | null
          toast_restaurant_user_id?: string | null
          toast_user_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "toast_employee_mappings_croo_user_id_fkey"
            columns: ["croo_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "toast_employee_mappings_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      toast_employee_wages: {
        Row: {
          captured_at: string
          hourly_wage: number
          id: string
          location_id: string
          toast_user_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          captured_at?: string
          hourly_wage: number
          id?: string
          location_id: string
          toast_user_id: string
          updated_at?: string
        }
        Update: {
          captured_at?: string
          hourly_wage?: number
          id?: string
          location_id?: string
          toast_user_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "toast_employee_wages_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      toast_employees: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          job_title: string | null
          location_id: string
          toast_guid: string | null
          toast_name: string
          toast_user_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          job_title?: string | null
          location_id: string
          toast_guid?: string | null
          toast_name: string
          toast_user_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          job_title?: string | null
          location_id?: string
          toast_guid?: string | null
          toast_name?: string
          toast_user_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "toast_employees_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      toast_robot_status: {
        Row: {
          alert_stage: number
          full_logins_count: number
          full_logins_date: string | null
          heartbeat_at: string | null
          labor_alert_stage: number
          last_alert_at: string | null
          last_dispatch_at: string | null
          location_id: string
          message: string | null
          run_id: string | null
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_stage?: number
          full_logins_count?: number
          full_logins_date?: string | null
          heartbeat_at?: string | null
          labor_alert_stage?: number
          last_alert_at?: string | null
          last_dispatch_at?: string | null
          location_id: string
          message?: string | null
          run_id?: string | null
          state?: string
          updated_at?: string
        }
        Update: {
          alert_stage?: number
          full_logins_count?: number
          full_logins_date?: string | null
          heartbeat_at?: string | null
          labor_alert_stage?: number
          last_alert_at?: string | null
          last_dispatch_at?: string | null
          location_id?: string
          message?: string | null
          run_id?: string | null
          state?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "toast_robot_status_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      toast_sales_cache: {
        Row: {
          avg_ticket: number
          check_count: number
          created_at: string
          data_source: string
          fetched_at: string
          flagged_no_sales: boolean
          guest_count: number
          hourly_data: NonNullable<Json>
          id: string
          location_id: string
          net_sales: number
          payments_data: Json | null
          raw_payload: Json | null
          sale_date: string
        }
        ComputedFields: never
        Insert: {
          avg_ticket?: number
          check_count?: number
          created_at?: string
          data_source: string
          fetched_at?: string
          flagged_no_sales?: boolean
          guest_count?: number
          hourly_data?: NonNullable<Json>
          id?: string
          location_id: string
          net_sales?: number
          payments_data?: Json | null
          raw_payload?: Json | null
          sale_date: string
        }
        Update: {
          avg_ticket?: number
          check_count?: number
          created_at?: string
          data_source?: string
          fetched_at?: string
          flagged_no_sales?: boolean
          guest_count?: number
          hourly_data?: NonNullable<Json>
          id?: string
          location_id?: string
          net_sales?: number
          payments_data?: Json | null
          raw_payload?: Json | null
          sale_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "toast_sales_cache_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      toast_shifts: {
        Row: {
          anomaly_count: number
          breaks: NonNullable<Json>
          croo_scheduled_shift_id: string | null
          croo_user_id: string | null
          employee_name: string
          external_employee_id: string | null
          id: string
          in_time: string
          is_tipped: boolean
          job_title: string | null
          location_id: string
          missed_breaks: NonNullable<Json>
          out_time: string | null
          overtime_seconds: number
          payable_seconds: number
          restaurant_user_id: string | null
          shift_date: string
          status: string
          tips: number
          toast_shift_id: string
          toast_user_id: string | null
          unpaid_break_seconds: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          anomaly_count?: number
          breaks?: NonNullable<Json>
          croo_scheduled_shift_id?: string | null
          croo_user_id?: string | null
          employee_name: string
          external_employee_id?: string | null
          id?: string
          in_time: string
          is_tipped?: boolean
          job_title?: string | null
          location_id: string
          missed_breaks?: NonNullable<Json>
          out_time?: string | null
          overtime_seconds?: number
          payable_seconds?: number
          restaurant_user_id?: string | null
          shift_date: string
          status?: string
          tips?: number
          toast_shift_id: string
          toast_user_id?: string | null
          unpaid_break_seconds?: number
          updated_at?: string
        }
        Update: {
          anomaly_count?: number
          breaks?: NonNullable<Json>
          croo_scheduled_shift_id?: string | null
          croo_user_id?: string | null
          employee_name?: string
          external_employee_id?: string | null
          id?: string
          in_time?: string
          is_tipped?: boolean
          job_title?: string | null
          location_id?: string
          missed_breaks?: NonNullable<Json>
          out_time?: string | null
          overtime_seconds?: number
          payable_seconds?: number
          restaurant_user_id?: string | null
          shift_date?: string
          status?: string
          tips?: number
          toast_shift_id?: string
          toast_user_id?: string | null
          unpaid_break_seconds?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "toast_shifts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      toast_status_restart_requests: {
        Row: {
          ack_note: string | null
          acked_at: string | null
          id: string
          location_id: string
          requested_at: string | null
          requested_by_token: string | null
        }
        ComputedFields: never
        Insert: {
          ack_note?: string | null
          acked_at?: string | null
          id?: string
          location_id: string
          requested_at?: string | null
          requested_by_token?: string | null
        }
        Update: {
          ack_note?: string | null
          acked_at?: string | null
          id?: string
          location_id?: string
          requested_at?: string | null
          requested_by_token?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "toast_status_restart_requests_requested_by_token_fkey"
            columns: ["requested_by_token"]
            isOneToOne: false
            referencedRelation: "toast_status_tokens"
            referencedColumns: ["id"]
          },
        ]
      }
      toast_status_tokens: {
        Row: {
          created_at: string | null
          id: string
          label: string | null
          last_used_at: string | null
          location_id: string
          revoked: boolean
          scope: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          label?: string | null
          last_used_at?: string | null
          location_id: string
          revoked?: boolean
          scope: string
          token_hash: string
        }
        Update: {
          created_at?: string | null
          id?: string
          label?: string | null
          last_used_at?: string | null
          location_id?: string
          revoked?: boolean
          scope?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "toast_status_tokens_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_dashboard_sections: {
        Row: {
          created_at: string
          display_order: number
          id: string
          is_visible: boolean
          location_id: string
          section_key: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          id?: string
          is_visible?: boolean
          location_id: string
          section_key: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          is_visible?: boolean
          location_id?: string
          section_key?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_dashboard_sections_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_location_notifications: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          location_id: string
          notification_type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          location_id: string
          notification_type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          location_id?: string
          notification_type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_location_notifications_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_locations: {
        Row: {
          created_at: string
          id: string
          location_id: string
          primary_station_id: string | null
          show_on_schedule: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          location_id: string
          primary_station_id?: string | null
          show_on_schedule?: boolean
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          location_id?: string
          primary_station_id?: string | null
          show_on_schedule?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_locations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_locations_primary_station_id_fkey"
            columns: ["primary_station_id"]
            isOneToOne: false
            referencedRelation: "location_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_notification_settings: {
        Row: {
          alert_enabled: boolean
          created_at: string
          email_enabled: boolean
          from_home: boolean | null
          id: string
          location_id: string | null
          notification_type: string
          push_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_enabled?: boolean
          created_at?: string
          email_enabled?: boolean
          from_home?: boolean | null
          id?: string
          location_id?: string | null
          notification_type: string
          push_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          alert_enabled?: boolean
          created_at?: string
          email_enabled?: boolean
          from_home?: boolean | null
          id?: string
          location_id?: string | null
          notification_type?: string
          push_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_notification_settings_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_notification_settings_email_backup_20261101: {
        Row: {
          email_enabled: boolean | null
          id: string
        }
        ComputedFields: never
        Insert: {
          email_enabled?: boolean | null
          id: string
        }
        Update: {
          email_enabled?: boolean | null
          id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_roles_backup_20261214: {
        Row: {
          backed_up_at: string
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string
          created_at?: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string | null
          user_id: string
        }
        Update: {
          backed_up_at?: string
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_schedule_preferences: {
        Row: {
          compact_view: boolean | null
          created_at: string
          drag_drop_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          compact_view?: boolean | null
          created_at?: string
          drag_drop_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          compact_view?: boolean | null
          created_at?: string
          drag_drop_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_signup_alerts: {
        Row: {
          created_at: string
          id: string
          signed_up_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          signed_up_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          signed_up_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_signup_alerts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_gap_alerts: {
        Row: {
          brand_id: string
          category_name: string | null
          created_at: string
          id: string
          item_number: string
          last_seen_at: string | null
          last_seen_invoice_id: string | null
          notes: string | null
          pack_size: string | null
          reported_by_locations: NonNullable<Json>
          resolved_at: string | null
          status: string
          vendor_description: string | null
          vendor_name: string
          vendor_source: string
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          category_name?: string | null
          created_at?: string
          id?: string
          item_number: string
          last_seen_at?: string | null
          last_seen_invoice_id?: string | null
          notes?: string | null
          pack_size?: string | null
          reported_by_locations?: NonNullable<Json>
          resolved_at?: string | null
          status?: string
          vendor_description?: string | null
          vendor_name: string
          vendor_source: string
        }
        Update: {
          brand_id?: string
          category_name?: string | null
          created_at?: string
          id?: string
          item_number?: string
          last_seen_at?: string | null
          last_seen_invoice_id?: string | null
          notes?: string | null
          pack_size?: string | null
          reported_by_locations?: NonNullable<Json>
          resolved_at?: string | null
          status?: string
          vendor_description?: string | null
          vendor_name?: string
          vendor_source?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_gap_alerts_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_invoice_items: {
        Row: {
          cost_per_case: number | null
          created_at: string
          deposit: number | null
          discount: number | null
          id: string
          inner_layout: string | null
          invoice_id: string
          item_number: string | null
          list_price: number | null
          match_status: string
          matched_item_id: string | null
          matched_template_id: string | null
          oz_per_unit: number | null
          pack_size: string | null
          product_name: string
          quantity: number | null
          raw_description: string | null
          total_price: number | null
          unit: string | null
          unit_price: number | null
          units_per_case: number | null
        }
        ComputedFields: never
        Insert: {
          cost_per_case?: number | null
          created_at?: string
          deposit?: number | null
          discount?: number | null
          id?: string
          inner_layout?: string | null
          invoice_id: string
          item_number?: string | null
          list_price?: number | null
          match_status?: string
          matched_item_id?: string | null
          matched_template_id?: string | null
          oz_per_unit?: number | null
          pack_size?: string | null
          product_name: string
          quantity?: number | null
          raw_description?: string | null
          total_price?: number | null
          unit?: string | null
          unit_price?: number | null
          units_per_case?: number | null
        }
        Update: {
          cost_per_case?: number | null
          created_at?: string
          deposit?: number | null
          discount?: number | null
          id?: string
          inner_layout?: string | null
          invoice_id?: string
          item_number?: string | null
          list_price?: number | null
          match_status?: string
          matched_item_id?: string | null
          matched_template_id?: string | null
          oz_per_unit?: number | null
          pack_size?: string | null
          product_name?: string
          quantity?: number | null
          raw_description?: string | null
          total_price?: number | null
          unit?: string | null
          unit_price?: number | null
          units_per_case?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "vendor_invoice_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "vendor_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_invoice_items_matched_item_id_fkey"
            columns: ["matched_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_invoice_items_matched_template_id_fkey"
            columns: ["matched_template_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_invoices: {
        Row: {
          created_at: string
          delivery_date: string | null
          id: string
          image_url: string | null
          inventory_count_id: string | null
          invoice_date: string | null
          invoice_number: string | null
          location_id: string
          parsed_at: string | null
          profile: string | null
          review_status: string | null
          self_checks: Json | null
          status: string
          total_amount: number | null
          updated_at: string
          uploaded_by: string | null
          vendor_name: string
          vendor_name_normalized: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery_date?: string | null
          id?: string
          image_url?: string | null
          inventory_count_id?: string | null
          invoice_date?: string | null
          invoice_number?: string | null
          location_id: string
          parsed_at?: string | null
          profile?: string | null
          review_status?: string | null
          self_checks?: Json | null
          status?: string
          total_amount?: number | null
          updated_at?: string
          uploaded_by?: string | null
          vendor_name: string
          vendor_name_normalized?: string | null
        }
        Update: {
          created_at?: string
          delivery_date?: string | null
          id?: string
          image_url?: string | null
          inventory_count_id?: string | null
          invoice_date?: string | null
          invoice_number?: string | null
          location_id?: string
          parsed_at?: string | null
          profile?: string | null
          review_status?: string | null
          self_checks?: Json | null
          status?: string
          total_amount?: number | null
          updated_at?: string
          uploaded_by?: string | null
          vendor_name?: string
          vendor_name_normalized?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vendor_invoices_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_name_candidates: {
        Row: {
          brand_id: string | null
          created_at: string
          id: string
          invoice_id: string | null
          location_id: string | null
          normalized_name: string
          raw_name: string
          resolved_at: string | null
          resolved_by: string | null
          resolved_vendor_id: string | null
          similarity_score: number | null
          status: string
          suggested_vendor_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          created_at?: string
          id?: string
          invoice_id?: string | null
          location_id?: string | null
          normalized_name: string
          raw_name: string
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_vendor_id?: string | null
          similarity_score?: number | null
          status?: string
          suggested_vendor_id?: string | null
          updated_at?: string
        }
        Update: {
          brand_id?: string | null
          created_at?: string
          id?: string
          invoice_id?: string | null
          location_id?: string | null
          normalized_name?: string
          raw_name?: string
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_vendor_id?: string | null
          similarity_score?: number | null
          status?: string
          suggested_vendor_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_name_candidates_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_name_candidates_resolved_vendor_id_fkey"
            columns: ["resolved_vendor_id"]
            isOneToOne: false
            referencedRelation: "vendor_registry"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_name_candidates_suggested_vendor_id_fkey"
            columns: ["suggested_vendor_id"]
            isOneToOne: false
            referencedRelation: "vendor_registry"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_registry: {
        Row: {
          category: string | null
          created_at: string
          display_name: string
          id: string
          is_integrated: boolean
          key: string
          sync_methods: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          display_name: string
          id?: string
          is_integrated?: boolean
          key: string
          sync_methods?: NonNullable<Json>
        }
        Update: {
          category?: string | null
          created_at?: string
          display_name?: string
          id?: string
          is_integrated?: boolean
          key?: string
          sync_methods?: NonNullable<Json>
        }
        Relationships: []
      }
      vendor_registry_aliases: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          normalized_alias: string
          raw_alias: string | null
          vendor_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          normalized_alias: string
          raw_alias?: string | null
          vendor_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          normalized_alias?: string
          raw_alias?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_registry_aliases_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendor_registry"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_sku_health: {
        Row: {
          available_since: string | null
          brand_id: string
          created_at: string
          days_not_seen: number
          first_seen_at: string
          id: string
          last_location_id: string | null
          last_price: number | null
          last_seen_at: string
          last_seen_on_bid_list: string | null
          manager_deactivated_override: boolean
          product_name: string | null
          status: Database["public"]["Enums"]["vendor_sku_status"]
          updated_at: string
          vendor_sku: string
          vendor_source: string
          vendor_territory: string
        }
        ComputedFields: never
        Insert: {
          available_since?: string | null
          brand_id: string
          created_at?: string
          days_not_seen?: number
          first_seen_at?: string
          id?: string
          last_location_id?: string | null
          last_price?: number | null
          last_seen_at?: string
          last_seen_on_bid_list?: string | null
          manager_deactivated_override?: boolean
          product_name?: string | null
          status?: Database["public"]["Enums"]["vendor_sku_status"]
          updated_at?: string
          vendor_sku: string
          vendor_source: string
          vendor_territory?: string
        }
        Update: {
          available_since?: string | null
          brand_id?: string
          created_at?: string
          days_not_seen?: number
          first_seen_at?: string
          id?: string
          last_location_id?: string | null
          last_price?: number | null
          last_seen_at?: string
          last_seen_on_bid_list?: string | null
          manager_deactivated_override?: boolean
          product_name?: string | null
          status?: Database["public"]["Enums"]["vendor_sku_status"]
          updated_at?: string
          vendor_sku?: string
          vendor_source?: string
          vendor_territory?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_sku_health_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_sku_health_last_location_id_fkey"
            columns: ["last_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_sync_runs: {
        Row: {
          completed_at: string | null
          created_at: string
          detail: NonNullable<Json>
          error: string | null
          gaps_raised: number
          id: string
          items_priced: number
          items_seen: number
          items_unpriced: number
          location_id: string | null
          pack_configs_queued: number
          run_date: string
          stage: string
          started_at: string | null
          status: string
          updated_at: string
          vendor: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          error?: string | null
          gaps_raised?: number
          id?: string
          items_priced?: number
          items_seen?: number
          items_unpriced?: number
          location_id?: string | null
          pack_configs_queued?: number
          run_date: string
          stage: string
          started_at?: string | null
          status?: string
          updated_at?: string
          vendor: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          error?: string | null
          gaps_raised?: number
          id?: string
          items_priced?: number
          items_seen?: number
          items_unpriced?: number
          location_id?: string | null
          pack_configs_queued?: number
          run_date?: string
          stage?: string
          started_at?: string | null
          status?: string
          updated_at?: string
          vendor?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_sync_runs_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      visual_alert_queue: {
        Row: {
          alert_type: Database["public"]["Enums"]["visual_alert_type"]
          body: string | null
          created_at: string
          expires_at: string
          id: string
          location_id: string | null
          notification_id: string
          ref_id: string
          seen_at: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_type: Database["public"]["Enums"]["visual_alert_type"]
          body?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          location_id?: string | null
          notification_id: string
          ref_id: string
          seen_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          alert_type?: Database["public"]["Enums"]["visual_alert_type"]
          body?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          location_id?: string | null
          notification_id?: string
          ref_id?: string
          seen_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      wage_history: {
        Row: {
          created_at: string | null
          created_by: string | null
          effective_date: string
          hourly_wage: number
          id: string
          notes: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          effective_date: string
          hourly_wage: number
          id?: string
          notes?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          effective_date?: string
          hourly_wage?: number
          id?: string
          notes?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wage_history_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wage_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      watch_devices: {
        Row: {
          allowed_location_ids: string[] | null
          created_at: string
          created_by: string | null
          device_kind: string
          id: string
          label: string
          last_active_at: string | null
          location_id: string
          organization_id: string
          revoked_at: string | null
          revoked_by: string | null
          token_hash: string
          token_hint: string | null
        }
        ComputedFields: never
        Insert: {
          allowed_location_ids?: string[] | null
          created_at?: string
          created_by?: string | null
          device_kind?: string
          id?: string
          label?: string
          last_active_at?: string | null
          location_id: string
          organization_id: string
          revoked_at?: string | null
          revoked_by?: string | null
          token_hash: string
          token_hint?: string | null
        }
        Update: {
          allowed_location_ids?: string[] | null
          created_at?: string
          created_by?: string | null
          device_kind?: string
          id?: string
          label?: string
          last_active_at?: string | null
          location_id?: string
          organization_id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          token_hash?: string
          token_hint?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "watch_devices_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "watch_devices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      week_template_assignments: {
        Row: {
          am_splh_goal: number | null
          created_at: string
          day_of_week: number
          id: string
          pm_splh_goal: number | null
          shift_template_id: string
          week_template_id: string
        }
        ComputedFields: never
        Insert: {
          am_splh_goal?: number | null
          created_at?: string
          day_of_week: number
          id?: string
          pm_splh_goal?: number | null
          shift_template_id: string
          week_template_id: string
        }
        Update: {
          am_splh_goal?: number | null
          created_at?: string
          day_of_week?: number
          id?: string
          pm_splh_goal?: number | null
          shift_template_id?: string
          week_template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "week_template_assignments_shift_template_id_fkey"
            columns: ["shift_template_id"]
            isOneToOne: false
            referencedRelation: "shift_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "week_template_assignments_week_template_id_fkey"
            columns: ["week_template_id"]
            isOneToOne: false
            referencedRelation: "week_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      week_template_day_settings: {
        Row: {
          created_at: string
          day_of_week: number
          id: string
          labor_percentage_target: number | null
          projected_sales: number | null
          updated_at: string
          week_template_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day_of_week: number
          id?: string
          labor_percentage_target?: number | null
          projected_sales?: number | null
          updated_at?: string
          week_template_id: string
        }
        Update: {
          created_at?: string
          day_of_week?: number
          id?: string
          labor_percentage_target?: number | null
          projected_sales?: number | null
          updated_at?: string
          week_template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "week_template_day_settings_week_template_id_fkey"
            columns: ["week_template_id"]
            isOneToOne: false
            referencedRelation: "week_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      week_template_hourly_coverage: {
        Row: {
          created_at: string
          day_of_week: number
          hour: number
          id: string
          min_staff: number
          projected_sales: number | null
          updated_at: string
          week_template_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day_of_week: number
          hour: number
          id?: string
          min_staff?: number
          projected_sales?: number | null
          updated_at?: string
          week_template_id: string
        }
        Update: {
          created_at?: string
          day_of_week?: number
          hour?: number
          id?: string
          min_staff?: number
          projected_sales?: number | null
          updated_at?: string
          week_template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "week_template_hourly_coverage_week_template_id_fkey"
            columns: ["week_template_id"]
            isOneToOne: false
            referencedRelation: "week_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      week_templates: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_store_goal: boolean
          location_id: string | null
          target_weekly_hours: number | null
          template_name: string
          updated_at: string
          weekly_labor_percentage_target: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_store_goal?: boolean
          location_id?: string | null
          target_weekly_hours?: number | null
          template_name: string
          updated_at?: string
          weekly_labor_percentage_target?: number | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_store_goal?: boolean
          location_id?: string | null
          target_weekly_hours?: number | null
          template_name?: string
          updated_at?: string
          weekly_labor_percentage_target?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "week_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "week_templates_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      applicant_current_flags: {
        Row: {
          application_id: string | null
          created_at: string | null
          flag_color: Database["public"]["Enums"]["applicant_flag_color"] | null
          reason: string | null
          set_by: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "applicant_flags_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "job_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_counts_live: {
        Row: {
          completed_at: string | null
          count_date: string | null
          counted_at: string | null
          counted_by: string | null
          created_at: string | null
          duration_seconds: number | null
          id: string | null
          is_late_close: boolean | null
          is_sandbox: boolean | null
          late_close_notes: string | null
          location_id: string | null
          locked_at: string | null
          locked_by: string | null
          notes: string | null
          period_end_date: string | null
          period_type: string | null
          sales_end_override: string | null
          sales_start_override: string | null
          sandbox_owner: string | null
          started_at: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          count_date?: string | null
          counted_at?: string | null
          counted_by?: string | null
          created_at?: string | null
          duration_seconds?: number | null
          id?: string | null
          is_late_close?: boolean | null
          is_sandbox?: boolean | null
          late_close_notes?: string | null
          location_id?: string | null
          locked_at?: string | null
          locked_by?: string | null
          notes?: string | null
          period_end_date?: string | null
          period_type?: string | null
          sales_end_override?: string | null
          sales_start_override?: string | null
          sandbox_owner?: string | null
          started_at?: string | null
          status?: string | null
        }
        Update: {
          completed_at?: string | null
          count_date?: string | null
          counted_at?: string | null
          counted_by?: string | null
          created_at?: string | null
          duration_seconds?: number | null
          id?: string | null
          is_late_close?: boolean | null
          is_sandbox?: boolean | null
          late_close_notes?: string | null
          location_id?: string | null
          locked_at?: string | null
          locked_by?: string | null
          notes?: string | null
          period_end_date?: string | null
          period_type?: string | null
          sales_end_override?: string | null
          sales_start_override?: string | null
          sandbox_owner?: string | null
          started_at?: string | null
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_counts_counted_by_fkey"
            columns: ["counted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_counts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      v_store_pack_lens: {
        Row: {
          brand_template_id: string | null
          common_unit: string | null
          cost_per_common_unit: number | null
          count_units_per_case: number | null
          inner_qty: number | null
          inner_type: string | null
          location_id: string | null
          match_reason: string | null
          needs_review: boolean | null
          outer_qty: number | null
          outer_type: string | null
          pack_config_id: string | null
          show_cases: boolean | null
          show_common_unit: boolean | null
          show_inner_packs: boolean | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "brand_pack_configs_brand_template_id_fkey"
            columns: ["brand_template_id"]
            isOneToOne: false
            referencedRelation: "brand_inventory_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      _announcement_post_audience: {
        Args: { _channel_id: string }
        Returns: string
      }
      _announcement_post_visible_via_targets: {
        Args: { _post_id: string; _user: string }
        Returns: boolean
      }
      _announcement_target_allowed: {
        Args: {
          _home_location: string
          _target_location: string
          _user: string
        }
        Returns: boolean
      }
      _announcement_target_row_ok: {
        Args: { _audience: string; _location_id: string; _post_id: string }
        Returns: boolean
      }
      _apply_schedule_state: {
        Args: {
          _batch: string
          _dry_run: boolean
          _reverts?: string
          _schedule_id: string
          _source: string
          _target: Json
        }
        Returns: Json
      }
      _auto_deactivate_orphaned_staff: {
        Args: { _actor: string; _location_ids: string[] }
        Returns: number
      }
      _auto_reactivate_restored_staff: {
        Args: { _actor: string; _location_ids: string[] }
        Returns: number
      }
      _can_access_profile_gender: {
        Args: { _caller: string; _target: string }
        Returns: boolean
      }
      _can_approve_labor_rules: {
        Args: { _location_id: string; _user: string }
        Returns: boolean
      }
      _can_edit_schedule: {
        Args: { _location_id: string; _user: string }
        Returns: boolean
      }
      _can_manage_labor_rules: {
        Args: { _location_id: string; _user: string }
        Returns: boolean
      }
      _can_manage_location_tasks: {
        Args: { _location_id: string; _user_id: string }
        Returns: boolean
      }
      _can_manage_promo: {
        Args: {
          _brand_id: string
          _org_id: string
          _owner_type: string
          _uid: string
        }
        Returns: boolean
      }
      _can_moderate_announcement_comment: {
        Args: { _comment_id: string }
        Returns: boolean
      }
      _can_override_goal: { Args: { _user_id: string }; Returns: boolean }
      _can_see_shift_offer: {
        Args: { _offer_id: string; _user_id: string }
        Returns: boolean
      }
      _can_see_shift_offer_cols: {
        Args: {
          _offer_target: string
          _offered_by_user_id: string
          _offered_to_user_id: string
          _shift_id: string
          _user_id: string
        }
        Returns: boolean
      }
      _can_view_employee_wage: {
        Args: {
          _location_id: string
          _target_user_id: string
          _viewer_id: string
        }
        Returns: boolean
      }
      _can_view_salary: { Args: { _salary_id: string }; Returns: boolean }
      _checklist_response_has_photo: {
        Args: { _image_url: string; _text: string }
        Returns: boolean
      }
      _direct_offer_check_target: {
        Args: { _loc: string; _owner: string; _to: string }
        Returns: undefined
      }
      _direct_offer_lock: {
        Args: { _offer_id: string }
        Returns: Record<string, unknown>
      }
      _google_reviews_refresh_due: { Args: { _now?: string }; Returns: boolean }
      _gross_sum: {
        Args: { _from: string; _location_id: string; _to: string }
        Returns: number
      }
      _invert_log_rows: {
        Args: {
          _rows: Database["public"]["Tables"]["schedule_change_log"]["Row"][]
          _state: Json
        }
        Returns: Json
      }
      _is_announcement_post_author: {
        Args: { _post_id: string; _user: string }
        Returns: boolean
      }
      _is_shift_manager_plus: { Args: { _user_id: string }; Returns: boolean }
      _is_store_closed: {
        Args: { _date: string; _location_id: string }
        Returns: boolean
      }
      _labor_cache_refresh_from: {
        Args: { _from: string; _location_id: string }
        Returns: undefined
      }
      _labor_close_at: {
        Args: { _date: string; _location_id: string; _tz: string }
        Returns: string
      }
      _labor_close_at_from: {
        Args: {
          _close: string
          _date: string
          _is_closed: boolean
          _open: string
          _tz: string
        }
        Returns: string
      }
      _labor_close_habits_compute: {
        Args: { _as_of: string; _location_id: string }
        Returns: {
          avg_minutes: number
          key: string
          n: number
          scope: string
          trust: number
        }[]
      }
      _labor_close_predict_min: {
        Args: {
          _as_of?: string
          _band: string
          _dow: number
          _location_id: string
          _position?: string
          _use_position?: boolean
          _user_id: string
        }
        Returns: number
      }
      _labor_closer_rule: {
        Args: { _close_at: string; _latest_end: string; _s_end: string }
        Returns: string
      }
      _labor_estimate_detail: {
        Args: { _clock_in_punch_id: string }
        Returns: {
          close_at: string
          close_min: number
          floored_end: string
          last_punch: string
          last_punch_type: string
          max_open_hours: number
          next_clock_in: string
          reason: string
          scheduled_end: string
          tz: string
          uncapped_end: string
        }[]
      }
      _labor_goal_caller_ok: {
        Args: { _location_id: string }
        Returns: boolean
      }
      _labor_goals_resolve: { Args: { _location_id: string }; Returns: Json }
      _labor_ot_rule: {
        Args: { _date: string; _location_id: string }
        Returns: {
          active: boolean
          dt_mult: number
          dt_thr: number
          ot_mult: number
          ot_thr: number
        }[]
      }
      _labor_ot_span: {
        Args: { a: number; b: number; dt_thr: number; ot_thr: number }
        Returns: {
          dt: number
          ot: number
        }[]
      }
      _labor_outcome_exclude: {
        Args: {
          _actual_out: string
          _auto: boolean
          _edited: boolean
          _minutes: number
        }
        Returns: string
      }
      _labor_pace_baseline: {
        Args: { _date?: string; _location_id: string }
        Returns: Json
      }
      _labor_pace_break_owed_sec: {
        Args: { _gross: number; _location_id: string }
        Returns: number
      }
      _labor_pace_core: {
        Args: {
          _date: string
          _location_id: string
          _position?: boolean
          _smart: boolean
        }
        Returns: Json
      }
      _labor_pace_meal_sec: {
        Args: {
          _basis: string
          _duration: number
          _first_h: number
          _gross: number
          _min_unpaid: number
          _paid: boolean
          _second_h: number
          _waiver1: number
          _waiver2: number
        }
        Returns: number
      }
      _labor_pace_on_track_band: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      _labor_pace_pairs: {
        Args: { _date: string; _location_id: string; _src: string }
        Returns: {
          clock_in: string
          clock_out: string
          est_end: string
          is_open: boolean
          on_break: boolean
          shift_id: string
          taken_unpaid_sec: number
          user_id: string
          worked_sec: number
        }[]
      }
      _labor_pace_shift_eval: {
        Args: {
          _first_in: string
          _last_out: string
          _now: string
          _npairs: number
          _on_break: boolean
          _open: boolean
          _owed_sec: number
          _s_end: string
          _s_start: string
          _schedule_only: boolean
          _src: string
          _taken_sec: number
        }
        Returns: Record<string, unknown>
      }
      _labor_pace_template_end: {
        Args: {
          _clock_in: string
          _date: string
          _location_id: string
          _tz: string
        }
        Returns: string
      }
      _labor_pair_shifts: {
        Args: {
          _date: string
          _live: boolean
          _location_id: string
          _meal_rule_override?: boolean
          _new_rule?: boolean
        }
        Returns: {
          business_date: string
          clock_in: string
          clock_in_punch_id: string
          clock_out: string
          clock_out_punch_id: string
          estimated: boolean
          estimated_end: string
          max_unpaid_break_sec: number
          missing_clock_out: boolean
          open_shift_live: boolean
          paid_break_sec: number
          unclosed_break_count: number
          unpaid_sec: number
          user_id: string
          worked_sec: number
        }[]
      }
      _labor_rules_validate: {
        Args: {
          _row: Omit<
            Database["public"]["Tables"]["labor_rules"]["Row"],
            Database["public"]["Tables"]["labor_rules"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _labor_sales_band: { Args: { _pct: number }; Returns: string }
      _labor_scheduled_labor: {
        Args: { _date: string; _location_id: string }
        Returns: {
          dollars: number
          pct: number
        }[]
      }
      _labor_smart_close_adjust: {
        Args: {
          _now: string
          _pred_min: number
          _remaining_sec: number
          _s_end: string
          _state: string
        }
        Returns: Record<string, unknown>
      }
      _labor_totals_authorized: {
        Args: { _location_id: string }
        Returns: boolean
      }
      _labor_totals_for_date: {
        Args: { _date: string; _location_id: string; _show_live: boolean }
        Returns: {
          cost: number
          hours: number
        }[]
      }
      _legacy_get_cut_savings_total: {
        Args: { _cuts: Json; _location_id: string }
        Returns: {
          est_savings: number
          total_minutes: number
        }[]
      }
      _legacy_get_labor_totals_for_dates: {
        Args: { _dates: string[]; _location_id: string }
        Returns: {
          cost: number
          date: string
          hours: number
        }[]
      }
      _legacy_get_live_labor_totals: {
        Args: { _date: string; _location_id: string }
        Returns: {
          cost: number
          hours: number
        }[]
      }
      _legacy_labor_totals_for_date: {
        Args: { _date: string; _location_id: string; _show_live: boolean }
        Returns: {
          cost: number
          hours: number
        }[]
      }
      _location_business_date: {
        Args: { _location_id: string }
        Returns: string
      }
      _location_in_review_window: {
        Args: { _location_id: string; _now?: string }
        Returns: boolean
      }
      _org_role_notification_settings: {
        Args: { _location_id: string }
        Returns: {
          enabled: boolean
          notification_type: string
          role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      _org_role_permission_enabled: {
        Args: { _key: string; _location_id: string; _role: string }
        Returns: boolean
      }
      _osc_caller_ok: { Args: { _location_id: string }; Returns: boolean }
      _pace_hour: { Args: { _e: Json }; Returns: number }
      _pace_num: { Args: { _v: Json }; Returns: number }
      _paid_time_off_can_override: {
        Args: { _actor: string; _location_id: string }
        Returns: boolean
      }
      _paid_time_off_date_eligible: {
        Args: { _d: string; _location_id: string; _user_id: string }
        Returns: boolean
      }
      _paid_time_off_published_shift_dates: {
        Args: {
          _from: string
          _location_id: string
          _to: string
          _user_id: string
        }
        Returns: string[]
      }
      _pay_period_bounds: {
        Args: { _anchor: string; _d: string; _type: string }
        Returns: Record<string, unknown>
      }
      _pay_period_open_issues:
        | {
            Args: { _end: string; _start: string; _user: string }
            Returns: {
              blocking: boolean
              business_date: string
              clock_in: string
              clock_in_punch_id: string
              kind: string
              location_id: string
              location_name: string
              user_id: string
              user_name: string
            }[]
          }
        | {
            Args: {
              _end: string
              _location: string
              _start: string
              _user: string
            }
            Returns: {
              blocking: boolean
              business_date: string
              clock_in: string
              clock_in_punch_id: string
              kind: string
              location_id: string
              location_name: string
              user_id: string
              user_name: string
            }[]
          }
      _payroll_classify: {
        Args: { _rules: Json; _shifts: Json; _wage: number }
        Returns: Json
      }
      _pos_backfill_open_task: {
        Args: { _location_id: string; _task_type: string }
        Returns: boolean
      }
      _pos_backfill_start: {
        Args: { _integration_id: string; _resume: boolean }
        Returns: undefined
      }
      _pos_backfill_task_type: {
        Args: { _integration_type: string }
        Returns: string
      }
      _pos_clock_feed_fresh: {
        Args: { _location_id: string }
        Returns: boolean
      }
      _promo_json: {
        Args: {
          _p: Omit<
            Database["public"]["Tables"]["promo_trackers"]["Row"],
            Database["public"]["Tables"]["promo_trackers"]["ComputedFields"]
          >
          _uid: string
        }
        Returns: Json
      }
      _publish_schedule: {
        Args: { _by: string; _schedule_id: string }
        Returns: number
      }
      _punch_pin_lookup: {
        Args: { _log: boolean; _pin: string }
        Returns: Json
      }
      _punch_shift_segments: {
        Args: { _from: string; _location: string; _to: string; _user: string }
        Returns: {
          is_open: boolean
          member_ids: string[]
          seg_limit: string
          seg_start: string
        }[]
      }
      _rc_batch: {
        Args: { _bp_id: string; _location_id: string; _visited?: string[] }
        Returns: Json
      }
      _rc_brand_bp: { Args: { _bp_id: string }; Returns: string }
      _rc_caller_can_read_brand: {
        Args: { _brand_id: string }
        Returns: boolean
      }
      _rc_expand: {
        Args: { _qty: number; _unit: string }
        Returns: Record<string, unknown>
      }
      _rc_hash_can_oz: { Args: { _n: string }; Returns: number }
      _rc_item_line: {
        Args: {
          _location_id: string
          _qty: number
          _tpl: string
          _unit: string
        }
        Returns: Json
      }
      _rc_oz: { Args: { _key: string }; Returns: number }
      _rc_pack_oz: { Args: { _pack: string }; Returns: number }
      _rc_unit_key: { Args: { _u: string }; Returns: string }
      _rc_unit_label: { Args: { _u: string }; Returns: string }
      _resolve_goal: {
        Args: { _date: string; _location_id: string }
        Returns: number
      }
      _salary_can_manage: {
        Args: { _location_ids: string[]; _user_id: string }
        Returns: boolean
      }
      _salary_covers_user: {
        Args: { _date: string; _user_id: string }
        Returns: boolean
      }
      _salary_hourly_offset: {
        Args: { _date: string; _live: boolean; _location_id: string }
        Returns: number
      }
      _salary_labor_adjustment: {
        Args: { _date: string; _live: boolean; _location_id: string }
        Returns: number
      }
      _salary_labor_for_date: {
        Args: { _date: string; _location_id: string }
        Returns: number
      }
      _salary_people_for_date: {
        Args: { _date: string; _location_id: string }
        Returns: {
          amount: number
          salary_id: string
          user_id: string
        }[]
      }
      _salary_start_bounds: {
        Args: { _location_ids: string[]; _user_id: string }
        Returns: Json
      }
      _salary_store_open: {
        Args: { _date: string; _location_id: string }
        Returns: boolean
      }
      _salary_week_open_days: {
        Args: { _date: string; _location_id: string }
        Returns: number
      }
      _sales_caller_ok: {
        Args: { _location_id: string; _min_role: string }
        Returns: boolean
      }
      _sales_gross_rebuild: {
        Args: {
          _comp: number
          _discount: number
          _net: number
          _pos_source: string
          _promo: number
          _refund: number
        }
        Returns: number
      }
      _schedule_approval_required: {
        Args: { _location: string; _schedule: string; _user: string }
        Returns: boolean
      }
      _schedule_approvers: {
        Args: { _exclude: string; _location: string }
        Returns: string[]
      }
      _schedule_decider_check: {
        Args: {
          _sc: Omit<
            Database["public"]["Tables"]["schedules"]["Row"],
            Database["public"]["Tables"]["schedules"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _schedule_week_completed: {
        Args: { _keep?: string; _schedule_id: string }
        Returns: boolean
      }
      _schedule_week_completed_at: {
        Args: { _schedule_id: string }
        Returns: string
      }
      _schedule_week_labor_check: {
        Args: { _schedule_id: string }
        Returns: Json
      }
      _shift_change_desc: {
        Args: {
          _r: Omit<
            Database["public"]["Tables"]["schedule_change_log"]["Row"],
            Database["public"]["Tables"]["schedule_change_log"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _shift_cmp: { Args: { _s: Json }; Returns: Json }
      _shift_flags: {
        Args: { _end: string; _location_id: string; _start: string }
        Returns: {
          business_date: string
          clock_in: string
          clock_in_punch_id: string
          clock_out: string
          clock_out_punch_id: string
          details: Json
          flags: string[]
          paid_min: number
          user_id: string
        }[]
      }
      _shift_flags_with_rules: {
        Args: {
          _end: string
          _location_id: string
          _rules: Json
          _start: string
        }
        Returns: {
          business_date: string
          clock_in: string
          clock_in_punch_id: string
          clock_out: string
          clock_out_punch_id: string
          details: Json
          flags: string[]
          paid_min: number
          user_id: string
        }[]
      }
      _shift_has_started: { Args: { _shift_id: string }; Returns: boolean }
      _shift_offer_guard: {
        Args: { _offer_id: string }
        Returns: Record<string, unknown>
      }
      _shift_offer_location: { Args: { _offer_id: string }; Returns: string }
      _shift_offer_push: {
        Args: {
          _claimer?: string
          _dedup_suffix?: string
          _kind: string
          _offer_id: string
        }
        Returns: undefined
      }
      _store_closure_label: {
        Args: { _date: string; _location_id: string }
        Returns: string
      }
      _store_holiday_date: {
        Args: { _holiday_key: string; _year: number }
        Returns: string
      }
      _store_labor: {
        Args: { _date: string; _live: boolean; _location_id: string }
        Returns: {
          as_of: string
          cost: number
          hours: number
          is_live: boolean
          labor_pct: number
          net_sales: number
          source: string
        }[]
      }
      _store_pay_period: {
        Args: { _d: string; _location_id: string }
        Returns: Record<string, unknown>
      }
      _support_email_call: { Args: { _payload: Json }; Returns: undefined }
      _system_alert_in_location_scope: {
        Args: { _location_ids: string[] }
        Returns: boolean
      }
      _system_alert_in_role_scope: {
        Args: { _min_role: string }
        Returns: boolean
      }
      _system_alert_is_live: {
        Args: { _scheduled_for: string; _status: string }
        Returns: boolean
      }
      _tablet_mode_can_manage: {
        Args: { _location_id: string; _uid: string }
        Returns: boolean
      }
      _tablet_session_revoke_auth: {
        Args: { _auth_session_id: string }
        Returns: undefined
      }
      _temporary_availability_day_ranges: {
        Args: { _dow: string; _w: Json }
        Returns: unknown[]
      }
      _temporary_availability_normalize_windows: {
        Args: { _w: Json }
        Returns: Json
      }
      _toast_session_check_due: { Args: { _now?: string }; Returns: boolean }
      _tp_approval_guard: {
        Args: { _approved: Json; _touched: Json }
        Returns: undefined
      }
      _tz_valid_for_state: {
        Args: { _state: string; _tz: string }
        Returns: boolean
      }
      _update_marketplace_publication: {
        Args: { _shift_id: string }
        Returns: undefined
      }
      _us_state_list: {
        Args: Record<PropertyKey, never>
        Returns: {
          code: string
          name: string
          tz: string
        }[]
      }
      _validate_widget_authority: {
        Args: {
          _brand_id: string
          _created_by: string
          _loc_id: string
          _org_id: string
          _scope: string
          _uid: string
        }
        Returns: undefined
      }
      _wage_for_labor: {
        Args: { _date: string; _user_id: string }
        Returns: number
      }
      _wage_ladder_rank: { Args: { _role: string }; Returns: number }
      _wage_ladder_rank_of: { Args: { _user_id: string }; Returns: number }
      acknowledge_equipment_check: {
        Args: { _alert_id: string }
        Returns: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          acknowledged_by_name: string | null
          created_at: string
          equipment_type: string | null
          first_failed_day: string
          id: string
          item_id: string | null
          last_failed_day: string
          location_id: string
          location_name: string
          readings: NonNullable<Json>
          timezone: string | null
          unit_key: string
          unit_name: string
        }
        SetofOptions: {
          from: "*"
          to: "equipment_check_alerts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_generate_six_digit_pin: { Args: { _target: string }; Returns: Json }
      admin_get_employee_pin: { Args: { _user_id: string }; Returns: string }
      admin_reveal_six_digit_pin: { Args: { _target: string }; Returns: Json }
      admin_save_six_digit_pin: {
        Args: { _pin: string; _target: string }
        Returns: Json
      }
      admin_set_pending_punch_pin: {
        Args: { p_pin: string; p_target_user_id: string }
        Returns: Json
      }
      admin_unsend_message: {
        Args: { _message_id: string }
        Returns: undefined
      }
      am_system_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      announcement_post_recipients: {
        Args: { _post_id: string }
        Returns: {
          user_id: string
        }[]
      }
      app_role_rank: {
        Args: { _role: Database["public"]["Enums"]["app_role"] }
        Returns: number
      }
      applicant_get_hiring_chat: { Args: { _token: string }; Returns: Json }
      applicant_send_hiring_message: {
        Args: { _content: string; _token: string }
        Returns: string
      }
      apply_recipe_costs: {
        Args: { _brand_id: string }
        Returns: {
          items: number
          status: string
        }[]
      }
      apply_recipe_costs_all_brands: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      approve_labor_rule_proposal: {
        Args: { _fields: string[]; _note?: string; _proposal_id: string }
        Returns: {
          allow_early_clock_in: boolean
          allow_unscheduled_clock_in: boolean
          auto_clock_out_after_close_min: number
          auto_punch_out_time: string | null
          created_at: string | null
          daily_double_time_threshold: number | null
          daily_ot_max_wage: number | null
          daily_ot_window: string
          daily_overtime_threshold: number | null
          double_time_multiplier: number | null
          duplicate_tap_minutes: number
          early_clock_in_minutes: number
          field_sources: NonNullable<Json>
          flag_rest_breaks: boolean
          id: string
          laws_checked_at: string | null
          location_id: string
          long_break_grace_minutes: number
          long_shift_hours: number
          max_open_shift_hours: number
          meal_break_duration: number | null
          meal_break_hours: number | null
          meal_break_paid: boolean
          meal_deadline_hours: number | null
          meal_rule_basis: string
          meal_rule_pay_from: string | null
          meal_waiver_max_hours: number | null
          min_hours_between_shifts: number | null
          minor_rules: Json | null
          overtime_multiplier: number | null
          pay_period_start_date: string | null
          pay_period_type: string
          reporting_time_enabled: boolean
          reporting_time_max_hours: number | null
          reporting_time_min_hours: number | null
          rest_break_duration: number | null
          rest_break_hours: number | null
          rest_break_paid: boolean
          rule_name: string
          rules_reviewed_at: string | null
          rules_reviewed_by: string | null
          second_meal_break_hours: number | null
          second_meal_waiver_max_hours: number | null
          seventh_day_rule: boolean
          six_hour_meal_waiver_flag: boolean
          split_shift_enabled: boolean
          split_shift_gap_minutes: number | null
          state_code: string | null
          unpaid_break_min_minutes: number
          updated_at: string | null
          weekly_overtime_threshold: number | null
          workweek_start_dow: number
        }
        SetofOptions: {
          from: "*"
          to: "labor_rules"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      approve_schedule: { Args: { _schedule_id: string }; Returns: number }
      approve_shift_offer: {
        Args: { _claimer_id: string; _offer_id: string }
        Returns: undefined
      }
      assign_shift_offer: {
        Args: { _offer_id: string; _user_id: string }
        Returns: undefined
      }
      assign_user_to_location: {
        Args: { p_location_id: string; p_user_id: string }
        Returns: undefined
      }
      availability_approval_role_rank: {
        Args: { _role: Database["public"]["Enums"]["app_role"] }
        Returns: number
      }
      availability_highest_role_rank: {
        Args: { _user_id: string }
        Returns: number
      }
      availability_review_hint: {
        Args: { _requester_id: string; _reviewer_id: string }
        Returns: string
      }
      availability_review_permissions: {
        Args: { _request_ids: string[] }
        Returns: {
          can_review: boolean
          hint: string
          request_id: string
        }[]
      }
      brand_conversion_count: { Args: { _brand_id: string }; Returns: number }
      brand_price_outliers: {
        Args: { _brand_id: string }
        Returns: {
          ingredient_name: string
          median_unit_price: number
          problem: string
          recipes: string[]
          store: string
          store_unit_price: number
          template_id: string
          unit_label: string
        }[]
      }
      brand_recipe_pricing: {
        Args: { _bp_id: string }
        Returns: {
          ingredient_id: string
          ingredient_name: string
          is_sub: boolean
          max_cost: number
          median_cost: number
          median_unit_price: number
          min_cost: number
          outliers: Json
          quantity: number
          store_prices: Json
          stores_priced: number
          unit: string
          unit_label: string
        }[]
      }
      build_pan_sizes_from_template: {
        Args: {
          _baseline_key: string
          _enabled_keys: string[]
          _overrides: Json
          _units_per_lb: number
          _units_per_unit: number
        }
        Returns: Json
      }
      business_date: {
        Args: { _at?: string; _location_id: string }
        Returns: string
      }
      business_day_window: {
        Args: { _date: string; _location_id: string }
        Returns: {
          end_at: string
          start_at: string
        }[]
      }
      can_edit_schedule: {
        Args: { _location_id: string; _uid: string }
        Returns: boolean
      }
      can_manage_org_applications: {
        Args: { _organization_id: string; _user_id: string }
        Returns: boolean
      }
      can_manage_rejection_templates: {
        Args: { _organization_id: string; _user_id: string }
        Returns: boolean
      }
      can_manage_tablet_mode: {
        Args: { _location_id: string }
        Returns: boolean
      }
      can_manage_temporary_availability: {
        Args: { _user_id: string }
        Returns: boolean
      }
      can_review_availability_request: {
        Args: { _requester_id: string; _reviewer_id: string }
        Returns: boolean
      }
      can_see_admin_locations: { Args: { _user_id: string }; Returns: boolean }
      can_view_employee_wage: {
        Args: { _location_id?: string; _target_user_id: string }
        Returns: boolean
      }
      cancel_shift_offer: { Args: { _offer_id: string }; Returns: undefined }
      check_alerts_sql: { Args: Record<PropertyKey, never>; Returns: undefined }
      check_recovery_token: { Args: { _token_hash: string }; Returns: boolean }
      check_weekly_checklist_alerts_sql: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      checklist_nudge_status: {
        Args: { _checklist_id?: string; _location_id: string }
        Returns: {
          checklist_id: string
          completed_items: number
          family_id: string
          frequency: string
          is_complete: boolean
          is_locked: boolean
          lock_until_time: string
          template_type: string
          title: string
          total_items: number
        }[]
      }
      checklist_period_end: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["checklists"]["Row"],
            Database["public"]["Tables"]["checklists"]["ComputedFields"]
          >
          d: string
        }
        Returns: string
      }
      checklist_period_kind: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["checklists"]["Row"],
            Database["public"]["Tables"]["checklists"]["ComputedFields"]
          >
        }
        Returns: string
      }
      checklist_period_start: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["checklists"]["Row"],
            Database["public"]["Tables"]["checklists"]["ComputedFields"]
          >
          d: string
        }
        Returns: string
      }
      checklist_shows_on: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["checklists"]["Row"],
            Database["public"]["Tables"]["checklists"]["ComputedFields"]
          >
          d: string
        }
        Returns: boolean
      }
      claim_aloha_history_backfill: {
        Args: { _location_id: string }
        Returns: {
          attempts: number
          error: string | null
          location_id: string
          sale_date: string
          status: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "aloha_history_backfill_progress"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_checklist_photo: {
        Args: {
          _item_id: string
          _location_id: string
          _photo_hash: string
          _submission_id: string
        }
        Returns: boolean
      }
      cleanup_internal_logs: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_theo_chat_messages: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      clear_all_pending_pin_plaintext: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      clear_goal_override: {
        Args: { _location_id: string; _reason?: string; _sale_date: string }
        Returns: undefined
      }
      clear_schedule_drafts: {
        Args: { _dry_run?: boolean; _schedule_id: string }
        Returns: Json
      }
      clone_count_to_sandbox: {
        Args: { _source_count_id: string; _source_location_id: string }
        Returns: string
      }
      compute_recipe_costs: {
        Args: { _brand_id: string; _location_id?: string }
        Returns: {
          blueprint_id: string
          brand_yield_qty: number
          brand_yield_unit: string
          computed_batch_cost: number
          cost_per_yield_unit: number
          item_id: string
          item_name: string
          location_id: string
          location_name: string
          missing_ingredients: string[]
          old_cost: number
          old_yield_qty: number
          old_yield_unit: string
          proposed_cost: number
          status: string
          unpriced_ingredients: string[]
        }[]
      }
      convert_recipe_unit_to_count: {
        Args: { p_count_unit: string; p_recipe_unit: string }
        Returns: number
      }
      copy_schedule_week: {
        Args: {
          _from?: string
          _mode?: string
          _source_schedule_id: string
          _target_week_start: string
        }
        Returns: Json
      }
      create_announcement_post: {
        Args: {
          _badge_id?: string
          _body?: string
          _channel_id?: string
          _is_announcement?: boolean
          _location_id: string
          _location_ids: string[]
          _media?: Json
          _pinned?: boolean
          _require_confirm?: boolean
          _subject?: string
        }
        Returns: {
          allow_comments: boolean
          author_id: string
          badge_id: string | null
          body: string
          brand_id: string | null
          channel_id: string | null
          chat_id: string | null
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          is_announcement: boolean
          location_id: string | null
          media: NonNullable<Json>
          pinned: boolean
          pinned_at: string | null
          require_confirm: boolean
          subject: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "announcement_posts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_dashboard_widget: {
        Args: {
          _accent_color?: string
          _audience_roles?: Database["public"]["Enums"]["app_role"][]
          _authority_scope: string
          _brand_id?: string
          _config: Json
          _display_order?: number
          _location_id?: string
          _organization_id?: string
          _reference_id?: string
          _title?: string
          _widget_size?: string
          _widget_type: string
        }
        Returns: string
      }
      create_labor_rule_proposal: {
        Args: {
          _created_by: string
          _kind: string
          _location_id: string
          _model: string
          _notes: string
          _sources: Json
          _state_code: string
          _suggested: Json
        }
        Returns: {
          applied_fields: string[] | null
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          diff: NonNullable<Json>
          error: string | null
          expires_at: string
          id: string
          kind: string
          location_id: string
          model: string | null
          notes: string | null
          sources: NonNullable<Json>
          state_code: string | null
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "labor_rule_proposals"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cron_edge_headers: { Args: Record<PropertyKey, never>; Returns: Json }
      cross_location_shift_flags: {
        Args: { _end_date: string; _location_id: string; _start_date: string }
        Returns: {
          end_time: string
          is_published: boolean
          location_name: string
          paid_hours: number
          shift_date: string
          start_time: string
          user_id: string
        }[]
      }
      customer_review_attribution: {
        Args: {
          _anonymous: boolean
          _answers: Json
          _name: string
          _restaurant: string
          _role: string
        }
        Returns: string
      }
      customer_review_html_escape: { Args: { _text: string }; Returns: string }
      customer_review_public_text: { Args: { _text: string }; Returns: string }
      db_stall_capture_slow: {
        Args: { _late_ms: number; _taken_at: string }
        Returns: number
      }
      db_stall_digest: { Args: { _hours?: number }; Returns: Json }
      db_stall_mask: { Args: { _q: string }; Returns: string }
      db_stall_normalize: { Args: { _q: string }; Returns: string }
      db_stall_pt: { Args: { _t: string }; Returns: string }
      db_stall_source: {
        Args: { _app: string; _backend_type: string; _role: string }
        Returns: string
      }
      decide_time_off_request: {
        Args: {
          _decision_location_id?: string
          _denial_reason?: string
          _request_id: string
          _status: string
        }
        Returns: undefined
      }
      decline_direct_shift_offer: {
        Args: { _offer_id: string }
        Returns: undefined
      }
      decline_labor_rule_proposal: {
        Args: { _note?: string; _proposal_id: string }
        Returns: {
          applied_fields: string[] | null
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          diff: NonNullable<Json>
          error: string | null
          expires_at: string
          id: string
          kind: string
          location_id: string
          model: string | null
          notes: string | null
          sources: NonNullable<Json>
          state_code: string | null
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "labor_rule_proposals"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      delete_dashboard_widget: {
        Args: { _widget_id: string }
        Returns: undefined
      }
      delete_email: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      delete_time_punches_as: {
        Args: {
          _actor_id: string
          _location_ids: string[]
          _punch_ids: string[]
        }
        Returns: number
      }
      deny_shift_offer_claim: {
        Args: { _claimer_id: string; _offer_id: string }
        Returns: undefined
      }
      derive_store_region: {
        Args: { address: string }
        Returns: {
          state_code: string
          timezone: string
        }[]
      }
      dispatch_scheduled_quick_tasks: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      duplicate_checklist_as_draft: {
        Args: { _activation_at?: string; _source_id: string }
        Returns: string
      }
      dynamic_item_shows_on: {
        Args: {
          _d: string
          _days_of_week: number[]
          _repeat_mode: string
          _repeat_monthly_occurrence: number
          _repeat_start_date: string
        }
        Returns: boolean
      }
      edit_announcement_comment: {
        Args: { _body: string; _comment_id: string }
        Returns: undefined
      }
      effective_labor_rules: { Args: { _location_id: string }; Returns: Json }
      email_queue_dispatch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      end_employee_salary: {
        Args: { _last_day: string; _user_id: string }
        Returns: number
      }
      end_promo_tracker: { Args: { _id: string }; Returns: undefined }
      end_promo_tracker_by_title: { Args: { _title: string }; Returns: number }
      enqueue_email: {
        Args: { payload: Json; queue_name: string }
        Returns: number
      }
      event_nudge_status: {
        Args: { _event_id?: string; _location_id: string }
        Returns: {
          completed_today: boolean
          event_end_time: string
          event_id: string
          event_time: string
          is_today: boolean
          tagged_roles: Json
          title: string
        }[]
      }
      feed_channel_audience_recipients: {
        Args: { _channel_id: string; _location_id: string }
        Returns: {
          user_id: string
        }[]
      }
      fill_labor_pace_scorecard: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      generate_pairing_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      generate_unique_pin: { Args: Record<PropertyKey, never>; Returns: string }
      get_active_conversion: {
        Args: { p_template_id: string }
        Returns: {
          brand_id: string
          brand_template_id: string
          canonical_qty_per_inner: number
          canonical_unit: string
          created_at: string
          effective_from: string
          effective_to: string | null
          has_inner: boolean
          id: string
          inner_qty: number | null
          inner_unit: string | null
          outer_qty: number
          outer_unit: string
          source: string
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "item_conversions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_active_promo_tracker: {
        Args: { _location_id: string }
        Returns: Json
      }
      get_applications_by_email: {
        Args: { _email: string }
        Returns: {
          conversation_access_token: string
          full_name: string
          id: string
          location_name: string
          organization_brand_name: string
          organization_logo_url: string
          organization_name: string
          status: Database["public"]["Enums"]["application_status"]
          submitted_at: string
        }[]
      }
      get_chat_unread_counts: {
        Args: { _location_id: string; _user_id: string }
        Returns: Json
      }
      get_checklist_answered_items: {
        Args: { _location_id: string; _windows: Json }
        Returns: {
          checklist_id: string
          item_ids: string[]
        }[]
      }
      get_corrective_action_transcript: {
        Args: { _writeup_id: string }
        Returns: string
      }
      get_corrective_action_transcript_admin: {
        Args: { _writeup_id: string }
        Returns: string
      }
      get_current_wage: {
        Args: { _location_id?: string; p_date?: string; p_user_id: string }
        Returns: number
      }
      get_current_wages_batch: {
        Args: { _location_id?: string; p_date?: string; p_user_ids: string[] }
        Returns: {
          hourly_wage: number
          user_id: string
        }[]
      }
      get_cut_history: {
        Args: {
          _day_of_week?: number
          _days?: number
          _hour?: number
          _location_id: string
          _sales_band?: string
        }
        Returns: Json
      }
      get_cut_savings_estimate: {
        Args: { _cuts: Json; _location_id: string }
        Returns: {
          minutes: number
          savings: number
          user_id: string
        }[]
      }
      get_cut_savings_total: {
        Args: { _cuts: Json; _location_id: string }
        Returns: {
          est_savings: number
          total_minutes: number
        }[]
      }
      get_gap_price_evidence: {
        Args: { _brand_id: string }
        Returns: {
          gap_id: string
          kind: string
          location_id: string
          pack_size: string
          price: number
          ref: string
          seen_on: string
          source: string
        }[]
      }
      get_gross_sales_periods: {
        Args: { _date: string; _location_id: string }
        Returns: {
          day_gross: number
          day_hourly: Json
          days: Json
          lm_mtd_gross: number
          lw_day_gross: number
          lw_wtd_gross: number
          ly_date: string
          ly_day_gross: number
          ly_month_gross: number
          ly_week_gross: number
          mtd_gross: number
          wtd_gross: number
          yday_gross: number
        }[]
      }
      get_gross_sales_range: {
        Args: { _end: string; _location_id: string; _start: string }
        Returns: {
          gross_days: number
          gross_sales: number
          sales_days: number
        }[]
      }
      get_invite_delivery_status: {
        Args: { _user_ids: string[] }
        Returns: {
          checked_at: string
          status: string
          user_id: string
        }[]
      }
      get_labor_pace: {
        Args: { _date?: string; _location_id: string }
        Returns: Json
      }
      get_labor_pace_report: {
        Args: { _from: string; _location_id: string; _to: string }
        Returns: Json
      }
      get_labor_pace_scorecard: {
        Args: { _days?: number; _location_id: string }
        Returns: Json
      }
      get_labor_totals_for_dates: {
        Args: { _dates: string[]; _location_id: string }
        Returns: {
          cost: number
          date: string
          hours: number
        }[]
      }
      get_live_labor_totals: {
        Args: { _date: string; _location_id: string }
        Returns: {
          cost: number
          hours: number
        }[]
      }
      get_location_google_reviews: {
        Args: { _location_id: string }
        Returns: {
          fetched_at: string
          google_maps_uri: string
          location_id: string
          rating: number
          reviews: Json
          user_rating_count: number
        }[]
      }
      get_next_system_alert: {
        Args: Record<PropertyKey, never>
        Returns: {
          action_kind: string
          action_label: string
          action_value: string | null
          audience: string
          body: string
          created_at: string
          created_by: string
          hero_media_path: string | null
          hero_media_type: string | null
          id: string
          kind: string
          location_ids: string[] | null
          min_role: string | null
          published_at: string | null
          scheduled_for: string | null
          status: string
          title: string
          video_url: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "system_alerts"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_period_cogs: {
        Args: {
          p_count_id?: string
          p_end: string
          p_location_id: string
          p_start: string
        }
        Returns: {
          begin_count_id: string
          beginning: number
          cogs: number
          cogs_pct: number
          count_id: string
          ending: number
          has_beginning: boolean
          net_sales: number
          order_count: number
          period_end: string
          period_start: string
          period_type: string
          purchases: number
          sales_end: string
          transfers_in: number
          transfers_out: number
        }[]
      }
      get_pin_migration_health: {
        Args: Record<PropertyKey, never>
        Returns: {
          full_name: string
          id: string
          location_ids: string[]
          location_names: string[]
          pin_pending: string
          pin_pending_plaintext: string
          pin_pending_set_at: string
        }[]
      }
      get_pos_backfill_progress: {
        Args: { _location_id: string }
        Returns: {
          card_state: string
          days_loaded: number
          goals_ready: boolean
          integration_type: string
          job_open: boolean
          last_error: string
          stage: string
          total_days: number
        }[]
      }
      get_profile_gender: { Args: { _user_id: string }; Returns: string }
      get_publishable_locations: {
        Args: { _user_id: string }
        Returns: {
          brand_id: string
          id: string
          name: string
          organization_id: string
        }[]
      }
      get_punch_pin_for_user: {
        Args: { _user_id: string }
        Returns: {
          pin_pending: string
          pin_pending_plaintext: string
          pin_pending_set_at: string
        }[]
      }
      get_salary_labor: {
        Args: { _end: string; _location_id: string; _start: string }
        Returns: {
          labor_date: string
          salaried_user_ids: string[]
          salary_dollars: number
        }[]
      }
      get_sales_comparisons: {
        Args: { _date: string; _location_id: string }
        Returns: {
          goal: number
          lw_net_sales: number
          ly_date: string
          ly_hourly_data: Json
          ly_mtd_net: number
          ly_net_sales: number
          ly_wtd_net: number
          mtd_net: number
          net_sales: number
          pace_adjusted_projection: number
          pace_calculated_at: string
          pace_month_projection: number
          pace_week_projection: number
          sale_date: string
          wtd_net: number
        }[]
      }
      get_sales_ly_totals: {
        Args: { _date: string; _location_id: string }
        Returns: {
          ly_day_total: number
          ly_month_total: number
          ly_week_total: number
        }[]
      }
      get_schedule_hidden_labor: {
        Args: { _end: string; _location_id: string; _start: string }
        Returns: {
          hidden_dollars: number
          hidden_hours: number
          labor_date: string
        }[]
      }
      get_store_labor: {
        Args: { _end: string; _location_ids: string[]; _start: string }
        Returns: {
          as_of: string
          cost: number
          date: string
          hours: number
          is_live: boolean
          labor_pct: number
          location_id: string
          net_sales: number
          source: string
        }[]
      }
      get_store_matrix: {
        Args: Record<PropertyKey, never>
        Returns: {
          brand_name: string
          fresh_kds_active: boolean
          integrations: Json
          is_active: boolean
          is_test: boolean
          location_id: string
          location_name: string
          org_name: string
        }[]
      }
      get_store_pack_lens: {
        Args: { _location_id: string }
        Returns: {
          brand_template_id: string
          common_unit: string
          cost_per_common_unit: number
          count_units_per_case: number
          inner_qty: number
          inner_type: string
          match_reason: string
          needs_review: boolean
          outer_qty: number
          outer_type: string
          pack_config_id: string
          show_cases: boolean
          show_common_unit: boolean
          show_inner_packs: boolean
        }[]
      }
      get_system_overview: { Args: { _hours?: number }; Returns: Json }
      get_temperature_validation_entries: {
        Args: {
          p_from?: string
          p_limit?: number
          p_location_id?: string
          p_offset?: number
          p_status?: string
          p_to?: string
        }
        Returns: {
          ai_latest: number
          ai_original: number
          ai_saved_known: boolean
          ai_saved_value: number
          checklist_title: string
          completed_by: string
          completer_name: string
          created_at: string
          edited_at: string
          edited_by: string
          editor_email: string
          editor_name: string
          equipment_type: string
          extracted_temperature: number
          id: string
          is_confirmed: boolean
          is_override: boolean
          is_rescan: boolean
          item_id: string
          item_question: string
          last_scan_at: string
          local_day: string
          location_id: string
          location_name: string
          photo_url: string
          previous_value: number
          raw_ai_attempts: Json
          read_issue_count: number
          read_issue_reasons: string[]
          scan_count: number
          submission_id: string
          temperature_unconfirmed: boolean
          temperature_valid: boolean
          temperature_validated_at: string
          total_count: number
          tracked: boolean
        }[]
      }
      get_theo_unread: {
        Args: { p_location_id: string }
        Returns: {
          latest_created_at: string
          latest_message_id: string
          latest_preview: string
          unread_count: number
        }[]
      }
      get_theo_usage: {
        Args: { _end: string; _start: string }
        Returns: {
          ai_by_model: Json
          ai_calls: number
          chat_questions: number
          completion_tokens: number
          last_used: string
          location_id: string
          location_name: string
          prompt_tokens: number
          tts_chars: number
          unrecorded_talks: number
          user_id: string
          user_name: string
          voice_questions: number
          voice_seconds: number
          voice_sessions: number
        }[]
      }
      get_tracker_ranking: {
        Args: {
          _end_date: string
          _location_id: string
          _location_refs: string[]
          _scope: string
          _start_date: string
        }
        Returns: {
          location_id: string
          location_name: string
          net_sales: number
          product_mix: Json
          sale_date: string
        }[]
      }
      get_unread_chat_count: { Args: { _user_id: string }; Returns: number }
      get_user_location_ids: { Args: { _user_id: string }; Returns: string[] }
      get_user_role: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["app_role"]
      }
      get_visible_wages_batch: {
        Args: { _location_id?: string; p_date?: string; p_user_ids: string[] }
        Returns: {
          can_view: boolean
          hourly_wage: number
          user_id: string
        }[]
      }
      has_active_location_integration: {
        Args: { _integration_type: string; _location_id: string }
        Returns: boolean
      }
      has_brand_access: {
        Args: { _organization_id: string; _user_id: string }
        Returns: boolean
      }
      has_brand_access_via_location: {
        Args: { _location_id: string; _user_id: string }
        Returns: boolean
      }
      has_chat_store_access: {
        Args: {
          _location_id: string
          _location_ids: string[]
          _user_id: string
        }
        Returns: boolean
      }
      has_location_access: {
        Args: { _location_id: string; _user_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      has_role_or_higher: {
        Args: { _minimum_role: string; _user_id: string }
        Returns: boolean
      }
      heal_orphan_blueprint: {
        Args: { _blueprint_id: string; _target_location_id?: string }
        Returns: Json
      }
      increment_croo_cash: {
        Args: { amount: number; user_id: string }
        Returns: undefined
      }
      is_brand_admin: {
        Args: { _brand_id: string; _user_id: string }
        Returns: boolean
      }
      is_brand_integration_enabled: {
        Args: { _brand_id: string; _integration_key: string }
        Returns: boolean
      }
      is_brand_or_super_admin: { Args: { _user_id: string }; Returns: boolean }
      is_chat_member: {
        Args: { _chat_id: string; _user_id: string }
        Returns: boolean
      }
      is_checklist_assignment_approver: {
        Args: {
          _assignment: Omit<
            Database["public"]["Tables"]["checklist_assignments"]["Row"],
            Database["public"]["Tables"]["checklist_assignments"]["ComputedFields"]
          >
          _user_id: string
        }
        Returns: boolean
      }
      is_kb_editor: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_org_active: { Args: { _org_id: string }; Returns: boolean }
      is_org_admin: {
        Args: { _organization_id: string; _user_id: string }
        Returns: boolean
      }
      is_org_member: {
        Args: { _organization_id: string; _user_id: string }
        Returns: boolean
      }
      is_punch_device: { Args: { _user_id: string }; Returns: boolean }
      is_super_admin: { Args: { _user_id: string }; Returns: boolean }
      is_system_admin: { Args: { _user_id: string }; Returns: boolean }
      is_task_assignee: {
        Args: { _task_id: string; _user_id: string }
        Returns: boolean
      }
      is_task_writeup_employee: {
        Args: { _task_id: string; _user_id: string }
        Returns: boolean
      }
      labor_day_totals: {
        Args: { _date: string; _live: boolean; _location_id: string }
        Returns: {
          cost: number
          hours: number
          open_shift_count: number
          unclosed_break_count: number
          wage_missing_count: number
        }[]
      }
      labor_day_user_totals: {
        Args: { _date: string; _live: boolean; _location_id: string }
        Returns: {
          cost: number
          dt_hours: number
          open_shift: boolean
          ot_hours: number
          paid_hours: number
          premium_cost: number
          unclosed_break_count: number
          unpaid_break_hours: number
          user_id: string
          wage: number
          wage_missing: boolean
        }[]
      }
      labor_estimated_end: {
        Args: { _clock_in_punch_id: string }
        Returns: string
      }
      labor_goal_display: {
        Args: { _date?: string; _location_id: string }
        Returns: Json
      }
      labor_goal_pct: {
        Args: { _date?: string; _location_id: string }
        Returns: number
      }
      labor_goals: { Args: { _location_id: string }; Returns: Json }
      labor_new_rule_start: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      labor_rule_check_allowed: {
        Args: { _kind: string; _location_id: string }
        Returns: Json
      }
      labor_shift_outcomes_backfill: {
        Args: { _from: string; _location_id: string; _to: string }
        Returns: number
      }
      labor_shift_outcomes_build: {
        Args: { _date: string; _location_id: string }
        Returns: number
      }
      labor_shifts: {
        Args: { _end: string; _location_id: string; _start: string }
        Returns: {
          auto_clock_out: boolean
          auto_reviewed: boolean
          business_date: string
          clock_in: string
          clock_in_punch_id: string
          clock_out: string
          clock_out_punch_id: string
          cost: number
          dt_hours: number
          estimated: boolean
          estimated_end: string
          ignored_duplicates: number
          meal_break_missing: boolean
          missing_clock_out: boolean
          open_shift_live: boolean
          ot_hours: number
          paid_break_min: number
          paid_hours: number
          premium_cost: number
          resolved_at: string
          resolved_by: string
          resolved_zero: boolean
          unclosed_break: boolean
          unpaid_break_min: number
          user_id: string
          wage: number
          wage_missing: boolean
        }[]
      }
      labor_smart_close_backtest: {
        Args: { _at?: string; _days?: number; _location_id: string }
        Returns: Json
      }
      labor_source_for: { Args: { _location_id: string }; Returns: string }
      labor_week_pay: { Args: { _rules: Json; _shifts: Json }; Returns: Json }
      list_promo_trackers: { Args: { _location_id: string }; Returns: Json }
      list_public_customer_reviews: {
        Args: Record<PropertyKey, never>
        Returns: {
          attribution: string
          created_at: string
          id: string
          quote: string
        }[]
      }
      list_system_admins: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          full_name: string
          granted_at: string
          user_id: string
        }[]
      }
      location_is_live: { Args: { _location_id: string }; Returns: boolean }
      location_pos_source: { Args: { _location_id: string }; Returns: string }
      log_pin_nudge: { Args: { p_target_user_id: string }; Returns: Json }
      manager_decline_direct_shift_offer: {
        Args: { _offer_id: string }
        Returns: undefined
      }
      mark_inbox_seen: { Args: { _ids?: string[] }; Returns: undefined }
      mark_theo_read: {
        Args: { p_location_id: string; p_message_id: string }
        Returns: undefined
      }
      match_vendor_name: {
        Args: { _name: string }
        Returns: {
          display_name: string
          exact: boolean
          score: number
          vendor_id: string
          vendor_key: string
        }[]
      }
      move_to_dlq: {
        Args: {
          dlq_name: string
          message_id: number
          payload: Json
          source_queue: string
        }
        Returns: number
      }
      my_dnd_on: { Args: Record<PropertyKey, never>; Returns: boolean }
      my_labor_rules_access: { Args: { _location_id: string }; Returns: Json }
      my_location_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      next_customer_review_question_set: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      normalize_person_name: { Args: { input: string }; Returns: string }
      normalize_vendor_name: { Args: { _name: string }; Returns: string }
      offer_shift_direct: {
        Args: { _shift_id: string; _to_user_id: string }
        Returns: string
      }
      oneshot_backfill_qu_pmix: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      original_shift_changes: {
        Args: {
          _from: string
          _location_id: string
          _to: string
          _user_id?: string
        }
        Returns: {
          details: Json
          gave_away: number
          kept: number
          moved_off: number
          og_shifts: number
          removed: number
          user_id: string
        }[]
      }
      paid_time_off_eligible_dates: {
        Args: { _from: string; _to: string; _user_id: string }
        Returns: {
          eligible_date: string
          location_id: string
          location_name: string
          period_end: string
          period_start: string
        }[]
      }
      pay_period_open_issues: {
        Args: { _period_id: string }
        Returns: {
          blocking: boolean
          business_date: string
          clock_in: string
          clock_in_punch_id: string
          kind: string
          location_id: string
          location_name: string
          user_id: string
          user_name: string
        }[]
      }
      payroll_hours: {
        Args: { _end: string; _location_id: string; _start: string }
        Returns: {
          dt_hours: number
          full_name: string
          open_shift_count: number
          ot_hours: number
          pto_hours: number
          regular_hours: number
          total_paid_hours: number
          user_id: string
          wage: number
          wage_missing: boolean
          weeks: Json
        }[]
      }
      perform_checklist_swap: { Args: { _draft_id: string }; Returns: boolean }
      perm_delete_audit_finish: {
        Args: {
          _audit_id: string
          _auth: Json
          _storage: Json
          _warnings: Json
        }
        Returns: undefined
      }
      perm_delete_employee: {
        Args: { _caller: string; _target: string }
        Returns: Json
      }
      perm_delete_employee_restore: {
        Args: { _audit_id: string }
        Returns: undefined
      }
      pfg_swap_credentials: {
        Args: {
          p_expected_old_refresh_token: string
          p_integration_id: string
          p_new_credentials: Json
        }
        Returns: boolean
      }
      pfg_swap_credentials_ropc: {
        Args: { p_integration_id: string; p_new_credentials: Json }
        Returns: boolean
      }
      pin6_can_manage: {
        Args: { _caller: string; _target: string }
        Returns: boolean
      }
      pin6_is_taken: {
        Args: { _exclude: string; _location?: string; _pin: string }
        Returns: boolean
      }
      preview_shift_flags: {
        Args: {
          _end: string
          _location_id: string
          _rules: Json
          _start: string
        }
        Returns: {
          flag: string
          n: number
        }[]
      }
      profile_at_punch_device_location: {
        Args: { _device_user_id: string; _profile_id: string }
        Returns: boolean
      }
      prune_alert_queue: { Args: { days_to_keep?: number }; Returns: number }
      prune_checklist_notification_logs: {
        Args: { days_to_keep?: number }
        Returns: number
      }
      prune_email_queue: { Args: { days_to_keep?: number }; Returns: number }
      prune_inventory_count_audit_log: {
        Args: { days_to_keep?: number }
        Returns: number
      }
      prune_pfg_refresh_audit: {
        Args: { days_to_keep?: number }
        Returns: number
      }
      prune_punch_clock_attempts: {
        Args: { days_to_keep?: number }
        Returns: number
      }
      prune_visual_alert_queue: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      publish_schedule: { Args: { _schedule_id: string }; Returns: number }
      punch_clock_device_lookup_pin: { Args: { _pin: string }; Returns: Json }
      punch_clock_get_role: { Args: { _user_id: string }; Returns: string }
      punch_clock_lookup_pin: {
        Args: { _location_id: string; _pin: string }
        Returns: {
          full_name: string
          id: string
          profile_photo_url: string
        }[]
      }
      punch_clock_set_six_digit_pin: {
        Args: { _pin: string; _token: string }
        Returns: Json
      }
      punch_clock_store_birthdays: {
        Args: { _location_id: string }
        Returns: {
          birth_day: number
          birth_month: number
          display_name: string
          first_name: string
          id: string
        }[]
      }
      punch_device_location: { Args: { _user_id: string }; Returns: string }
      purge_completed_week_change_log: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_old_client_debug_logs: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      queue_nightly_emails: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      queue_nightly_maintenance: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      queue_notification_email: {
        Args: {
          _chat_id?: string
          _email: string
          _html: string
          _location_id: string
          _ref: string
          _subject: string
          _type: string
          _user_id: string
        }
        Returns: boolean
      }
      read_email_batch: {
        Args: { batch_size: number; queue_name: string; vt: number }
        Returns: {
          message: Json
          msg_id: number
          read_ct: number
        }[]
      }
      reconcile_brand_deploy_log: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      record_labor_rule_check_failure: {
        Args: {
          _created_by: string
          _error: string
          _kind: string
          _location_id: string
        }
        Returns: {
          applied_fields: string[] | null
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          diff: NonNullable<Json>
          error: string | null
          expires_at: string
          id: string
          kind: string
          location_id: string
          model: string | null
          notes: string | null
          sources: NonNullable<Json>
          state_code: string | null
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "labor_rule_proposals"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_nudges: {
        Args: {
          _batch: string
          _business_date: string
          _cooldown_min?: number
          _family: string
          _location: string
          _message_raw: string
          _org: string
          _recipients: Json
          _sender: string
          _source: string
          _target_id: string
          _target_type: string
          _template_id: string
          _title: string
        }
        Returns: {
          last_sent_at: string
          log_id: string
          recipient_id: string
          status: string
        }[]
      }
      redirect_direct_shift_offer: {
        Args: { _offer_id: string; _to_user_id: string }
        Returns: undefined
      }
      refresh_all_pfg_tokens: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      refresh_labor_close_habits: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      remove_dashboard_cubes_20261101: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      replan_goal_cutover_20261101: {
        Args: {
          _end: string
          _goals: Json
          _location_id: string
          _start: string
          _today: string
        }
        Returns: Json
      }
      request_pos_sales_backfill: {
        Args: { _location_id: string }
        Returns: undefined
      }
      resolve_goal: {
        Args: { _date: string; _location_id: string }
        Returns: number
      }
      restore_announcement_comment: {
        Args: { _comment_id: string }
        Returns: undefined
      }
      restore_schedule: {
        Args: { _dry_run?: boolean; _schedule_id: string; _target: string }
        Returns: Json
      }
      revise_read_and_sign_document: {
        Args: { p_document_id: string; p_user_id: string }
        Returns: undefined
      }
      run_auto_clock_out: { Args: Record<PropertyKey, never>; Returns: Json }
      run_due_checklist_swaps: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      salary_start_bounds: {
        Args: { _location_ids: string[]; _user_id: string }
        Returns: Json
      }
      sales_pace_today: {
        Args: {
          _cur_h: number
          _cur_m: number
          _hourly: Json
          _net_sales: number
          _now?: string
          _stored: number
          _stored_at: string
        }
        Returns: number
      }
      save_count_item_with_legs: {
        Args: {
          p_count_item_id: string
          p_freeze_snapshots?: boolean
          p_legs: Json
          p_rollup_blocked?: boolean
        }
        Returns: Json
      }
      save_employee_salary: {
        Args: {
          _effective_from: string
          _splits: Json
          _user_id: string
          _weekly_salary: number
        }
        Returns: string
      }
      save_labor_rules: {
        Args: {
          _citations?: Json
          _location_id: string
          _note?: string
          _patch: Json
          _proposal_id?: string
          _source: string
        }
        Returns: {
          allow_early_clock_in: boolean
          allow_unscheduled_clock_in: boolean
          auto_clock_out_after_close_min: number
          auto_punch_out_time: string | null
          created_at: string | null
          daily_double_time_threshold: number | null
          daily_ot_max_wage: number | null
          daily_ot_window: string
          daily_overtime_threshold: number | null
          double_time_multiplier: number | null
          duplicate_tap_minutes: number
          early_clock_in_minutes: number
          field_sources: NonNullable<Json>
          flag_rest_breaks: boolean
          id: string
          laws_checked_at: string | null
          location_id: string
          long_break_grace_minutes: number
          long_shift_hours: number
          max_open_shift_hours: number
          meal_break_duration: number | null
          meal_break_hours: number | null
          meal_break_paid: boolean
          meal_deadline_hours: number | null
          meal_rule_basis: string
          meal_rule_pay_from: string | null
          meal_waiver_max_hours: number | null
          min_hours_between_shifts: number | null
          minor_rules: Json | null
          overtime_multiplier: number | null
          pay_period_start_date: string | null
          pay_period_type: string
          reporting_time_enabled: boolean
          reporting_time_max_hours: number | null
          reporting_time_min_hours: number | null
          rest_break_duration: number | null
          rest_break_hours: number | null
          rest_break_paid: boolean
          rule_name: string
          rules_reviewed_at: string | null
          rules_reviewed_by: string | null
          second_meal_break_hours: number | null
          second_meal_waiver_max_hours: number | null
          seventh_day_rule: boolean
          six_hour_meal_waiver_flag: boolean
          split_shift_enabled: boolean
          split_shift_gap_minutes: number | null
          state_code: string | null
          unpaid_break_min_minutes: number
          updated_at: string | null
          weekly_overtime_threshold: number | null
          workweek_start_dow: number
        }
        SetofOptions: {
          from: "*"
          to: "labor_rules"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_promo_tracker: {
        Args: {
          _brand_id: string
          _config: Json
          _ends_on: string
          _id: string
          _location_ids?: string[]
          _organization_id: string
          _owner_type: string
          _starts_on: string
          _title: string
        }
        Returns: string
      }
      save_shift_edits: {
        Args: {
          p_delete_ids: string[]
          p_expected: Json
          p_inserts: Json
          p_location_id: string
          p_updates: Json
          p_user_id: string
          p_window_from: string
          p_window_to: string
        }
        Returns: Json
      }
      schedule_week_labor_check: {
        Args: { _schedule_id: string }
        Returns: Json
      }
      scheduled_paid_hours: {
        Args: { _end: string; _rules: Json; _start: string }
        Returns: number
      }
      search_kb: {
        Args: { q: string }
        Returns: {
          id: string
          match_type: string
          rank: number
          slug: string
          snippet_hl: string
          title: string
          title_hl: string
        }[]
      }
      search_theo_knowledge: {
        Args: { p_embedding: string; p_limit?: number; p_location_id: string }
        Returns: {
          content: string
          id: string
          similarity: number
          topic: string
        }[]
      }
      seed_labor_rules_from_preset: {
        Args: { _location_id: string }
        Returns: {
          allow_early_clock_in: boolean
          allow_unscheduled_clock_in: boolean
          auto_clock_out_after_close_min: number
          auto_punch_out_time: string | null
          created_at: string | null
          daily_double_time_threshold: number | null
          daily_ot_max_wage: number | null
          daily_ot_window: string
          daily_overtime_threshold: number | null
          double_time_multiplier: number | null
          duplicate_tap_minutes: number
          early_clock_in_minutes: number
          field_sources: NonNullable<Json>
          flag_rest_breaks: boolean
          id: string
          laws_checked_at: string | null
          location_id: string
          long_break_grace_minutes: number
          long_shift_hours: number
          max_open_shift_hours: number
          meal_break_duration: number | null
          meal_break_hours: number | null
          meal_break_paid: boolean
          meal_deadline_hours: number | null
          meal_rule_basis: string
          meal_rule_pay_from: string | null
          meal_waiver_max_hours: number | null
          min_hours_between_shifts: number | null
          minor_rules: Json | null
          overtime_multiplier: number | null
          pay_period_start_date: string | null
          pay_period_type: string
          reporting_time_enabled: boolean
          reporting_time_max_hours: number | null
          reporting_time_min_hours: number | null
          rest_break_duration: number | null
          rest_break_hours: number | null
          rest_break_paid: boolean
          rule_name: string
          rules_reviewed_at: string | null
          rules_reviewed_by: string | null
          second_meal_break_hours: number | null
          second_meal_waiver_max_hours: number | null
          seventh_day_rule: boolean
          six_hour_meal_waiver_flag: boolean
          split_shift_enabled: boolean
          split_shift_gap_minutes: number | null
          state_code: string | null
          unpaid_break_min_minutes: number
          updated_at: string | null
          weekly_overtime_threshold: number | null
          workweek_start_dow: number
        }
        SetofOptions: {
          from: "*"
          to: "labor_rules"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      seed_location_nudge_templates: {
        Args: { _location_id: string }
        Returns: undefined
      }
      seed_org_role_settings: { Args: { _org: string }; Returns: undefined }
      send_back_schedule: {
        Args: { _message: string; _schedule_id: string }
        Returns: undefined
      }
      send_day_part_pulse: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      send_direct_shift_offer_to_pool: {
        Args: { _offer_id: string }
        Returns: undefined
      }
      send_hourly_sales_pulse: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      send_shift_overstay_alerts: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      set_goal_override: {
        Args: {
          _excluded_dates?: Json
          _location_id: string
          _reason?: string
          _sale_date: string
          _value: number
        }
        Returns: undefined
      }
      set_labor_goal: {
        Args: { _day_of_week?: number; _location_id: string; _pct?: number }
        Returns: Json
      }
      set_location_active: {
        Args: { _active: boolean; _location_id: string }
        Returns: Json
      }
      set_organization_active: {
        Args: { _active: boolean; _org_id: string }
        Returns: Json
      }
      set_pending_punch_pin: { Args: { p_pin: string }; Returns: Json }
      set_profile_gender: {
        Args: { _gender: string; _user_id: string }
        Returns: string
      }
      set_register_labor: {
        Args: { _integration_type: string; _location_id: string; _on: boolean }
        Returns: boolean
      }
      set_schedule_approval_settings: {
        Args: {
          _enabled?: boolean
          _location_id: string
          _mode?: string
          _roles?: Database["public"]["Enums"]["app_role"][]
        }
        Returns: Json
      }
      set_short_staffed_threshold: {
        Args: { _location_id: string; _threshold: number }
        Returns: number
      }
      set_store_goal_template: { Args: { _template_id: string }; Returns: Json }
      set_tablet_mode: {
        Args: { _enabled: boolean; _location_id: string }
        Returns: boolean
      }
      shift_flags: {
        Args: { _end: string; _location_id: string; _start: string }
        Returns: {
          business_date: string
          clock_in: string
          clock_in_punch_id: string
          clock_out: string
          clock_out_punch_id: string
          details: Json
          flags: string[]
          paid_min: number
          user_id: string
        }[]
      }
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      snapshot_labor_pace_scorecard: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      soft_delete_announcement_comment: {
        Args: { _comment_id: string }
        Returns: undefined
      }
      soft_delete_announcement_post: {
        Args: { _post_id: string }
        Returns: undefined
      }
      start_fresh_sandbox_count: {
        Args: { _source_location_id: string }
        Returns: string
      }
      store_blended_rate: {
        Args: { _date?: string; _location_id: string }
        Returns: number
      }
      submit_paid_time_off_override: {
        Args: {
          _end_date: string
          _end_time: string
          _hours_requested: number
          _location_id: string
          _notes: string
          _reason: string
          _start_date: string
          _start_time: string
          _time_scope: string
          _user_id: string
        }
        Returns: string
      }
      submit_schedule_for_approval: {
        Args: { _schedule_id: string }
        Returns: Json
      }
      sweep_pos_sales_backfills: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      tablet_session_check_code: {
        Args: { _code: string; _device_id: string }
        Returns: Json
      }
      tablet_session_end: {
        Args: { _reason: string; _tablet_session_id: string; _user_id: string }
        Returns: boolean
      }
      tablet_session_record: {
        Args: {
          _auth_session_id: string
          _device_id: string
          _location_id: string
          _ttl_seconds?: number
          _user_id: string
        }
        Returns: Json
      }
      tablet_sessions_expire: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      task_nudge_status: {
        Args: { _location_id: string; _task_id?: string }
        Returns: {
          alarm_done_this_interval: boolean
          completed_at: string
          expires_at: string
          icon_name: string
          is_active: boolean
          last_triggered_at: string
          show_on_dashboard: boolean
          subtasks_done: number
          subtasks_total: number
          task_id: string
          task_style: string
          title: string
          write_up_id: string
        }[]
      }
      time_off_request_at_my_stores: {
        Args: { _request_location_id: string; _requester_id: string }
        Returns: boolean
      }
      time_off_request_overlaps: {
        Args: { _request_id: string }
        Returns: {
          end_time: string
          kind: string
          location_id: string
          location_name: string
          overlap_date: string
          request_type: string
          start_time: string
          status: string
        }[]
      }
      time_off_request_store_info: {
        Args: { _request_ids: string[] }
        Returns: {
          blackouts: Json
          decided_action: string
          decided_at: string
          decided_by_name: string
          decision_location_id: string
          decision_location_name: string
          request_id: string
          submitted_location_id: string
          submitted_location_name: string
        }[]
      }
      toast_push_wage_to_profile: {
        Args: { _location_id: string; _toast_user_id: string }
        Returns: undefined
      }
      toast_status_request_restart: {
        Args: { _location_id: string; _token_id: string }
        Returns: Json
      }
      toggle_widget_hidden_for_self: {
        Args: { _widget_id: string }
        Returns: boolean
      }
      trigger_alarm_tasks_sql: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      undo_dash_quick_task: {
        Args: { _id: string; _kind: string }
        Returns: boolean
      }
      undo_schedule_change: {
        Args: { _dry_run?: boolean; _schedule_id: string }
        Returns: Json
      }
      undo_shift_offer: { Args: { _offer_id: string }; Returns: undefined }
      update_dashboard_widget: {
        Args: {
          _accent_color?: string
          _audience_roles?: Database["public"]["Enums"]["app_role"][]
          _authority_scope?: string
          _brand_id?: string
          _config?: Json
          _display_order?: number
          _is_active?: boolean
          _location_id?: string
          _organization_id?: string
          _reference_id?: string
          _title?: string
          _widget_id: string
          _widget_size?: string
          _widget_type?: string
        }
        Returns: undefined
      }
      upsert_vault_secret: {
        Args: { _name: string; _secret: string }
        Returns: string
      }
      upsert_vendor_gap_with_location: {
        Args: {
          _brand_id: string
          _category_name: string
          _item_number: string
          _location_id: string
          _location_name: string
          _pack_size: string
          _vendor_description: string
          _vendor_name: string
          _vendor_source: string
        }
        Returns: string
      }
      user_qualifies_for_channel_audience: {
        Args: { _channel_id: string; _location_id: string; _user_id: string }
        Returns: boolean
      }
      validate_6_digit_pin: { Args: { p_pin: string }; Returns: string }
      withdraw_availability_request: {
        Args: { _decision_location_id?: string; _request_id: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role:
        | "admin"
        | "manager"
        | "team_member"
        | "general_manager"
        | "shift_manager"
        | "super_admin"
        | "org_admin"
        | "brand_admin"
        | "fbc"
        | "shift_manager_in_training"
        | "scheduling_manager"
      applicant_flag_color: "none" | "green" | "yellow" | "red"
      application_status:
        | "pending"
        | "interested"
        | "interviewing"
        | "hired"
        | "rejected"
      i9_document_type:
        | "photo_id"
        | "ssn_card"
        | "work_authorization"
        | "passport"
      i9_request_status: "pending" | "uploaded" | "retrieved" | "expired"
      recipe_type_enum: "prep" | "sub_recipe" | "menu"
      support_ticket_category:
        | "ui_glitch"
        | "broken_feature"
        | "login_issues"
        | "data_sync_issues"
        | "notification_issues"
        | "scheduling_issues"
        | "other"
      support_ticket_status: "open" | "in_progress" | "resolved"
      vendor_sku_status: "active" | "stale" | "discontinued" | "needs_review"
      visual_alert_type:
        | "quick_task"
        | "overdue_checklist"
        | "checklist_nudge"
        | "quick_nudge"
        | "labor_rules_proposal"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: [
        "admin",
        "manager",
        "team_member",
        "general_manager",
        "shift_manager",
        "super_admin",
        "org_admin",
        "brand_admin",
        "fbc",
        "shift_manager_in_training",
        "scheduling_manager",
      ],
      applicant_flag_color: ["none", "green", "yellow", "red"],
      application_status: [
        "pending",
        "interested",
        "interviewing",
        "hired",
        "rejected",
      ],
      i9_document_type: [
        "photo_id",
        "ssn_card",
        "work_authorization",
        "passport",
      ],
      i9_request_status: ["pending", "uploaded", "retrieved", "expired"],
      recipe_type_enum: ["prep", "sub_recipe", "menu"],
      support_ticket_category: [
        "ui_glitch",
        "broken_feature",
        "login_issues",
        "data_sync_issues",
        "notification_issues",
        "scheduling_issues",
        "other",
      ],
      support_ticket_status: ["open", "in_progress", "resolved"],
      vendor_sku_status: ["active", "stale", "discontinued", "needs_review"],
      visual_alert_type: [
        "quick_task",
        "overdue_checklist",
        "checklist_nudge",
        "quick_nudge",
        "labor_rules_proposal",
      ],
    },
  },
} as const
