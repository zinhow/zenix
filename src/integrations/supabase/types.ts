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
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      deriv_accounts: {
        Row: {
          account_id: string
          account_type: string
          balance: number | null
          created_at: string
          currency: string
          display_name: string | null
          id: string
          is_active: boolean | null
          token: string
          updated_at: string
          user_id: string
        }
        Insert: {
          account_id: string
          account_type?: string
          balance?: number | null
          created_at?: string
          currency?: string
          display_name?: string | null
          id?: string
          is_active?: boolean | null
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_id?: string
          account_type?: string
          balance?: number | null
          created_at?: string
          currency?: string
          display_name?: string | null
          id?: string
          is_active?: boolean | null
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      engine_commands: {
        Row: {
          command_type: Database["public"]["Enums"]["engine_command_type"]
          created_at: string
          error_message: string | null
          id: string
          payload: Json | null
          processed_at: string | null
          session_id: string | null
          status: Database["public"]["Enums"]["engine_command_status"]
          strategy_id: string | null
          user_id: string
        }
        Insert: {
          command_type: Database["public"]["Enums"]["engine_command_type"]
          created_at?: string
          error_message?: string | null
          id?: string
          payload?: Json | null
          processed_at?: string | null
          session_id?: string | null
          status?: Database["public"]["Enums"]["engine_command_status"]
          strategy_id?: string | null
          user_id: string
        }
        Update: {
          command_type?: Database["public"]["Enums"]["engine_command_type"]
          created_at?: string
          error_message?: string | null
          id?: string
          payload?: Json | null
          processed_at?: string | null
          session_id?: string | null
          status?: Database["public"]["Enums"]["engine_command_status"]
          strategy_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "engine_commands_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "trading_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engine_commands_strategy_id_fkey"
            columns: ["strategy_id"]
            isOneToOne: false
            referencedRelation: "strategies"
            referencedColumns: ["id"]
          },
        ]
      }
      engine_logs: {
        Row: {
          contract_id: string | null
          created_at: string
          event_index: number | null
          event_type: string
          id: string
          message: string
          metadata: Json | null
          payout: number | null
          phase: string | null
          profit: number | null
          session_id: string | null
          severity: string
          stake: number | null
          symbol: string | null
          title: string
          user_id: string
        }
        Insert: {
          contract_id?: string | null
          created_at?: string
          event_index?: number | null
          event_type: string
          id?: string
          message?: string
          metadata?: Json | null
          payout?: number | null
          phase?: string | null
          profit?: number | null
          session_id?: string | null
          severity?: string
          stake?: number | null
          symbol?: string | null
          title: string
          user_id: string
        }
        Update: {
          contract_id?: string | null
          created_at?: string
          event_index?: number | null
          event_type?: string
          id?: string
          message?: string
          metadata?: Json | null
          payout?: number | null
          phase?: string | null
          profit?: number | null
          session_id?: string | null
          severity?: string
          stake?: number | null
          symbol?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "engine_logs_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "trading_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          deriv_account_type: string | null
          deriv_token: string | null
          display_name: string | null
          id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          deriv_account_type?: string | null
          deriv_token?: string | null
          display_name?: string | null
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          deriv_account_type?: string | null
          deriv_token?: string | null
          display_name?: string | null
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      strategies: {
        Row: {
          alvo_lucro: number | null
          copiar_params: boolean | null
          created_at: string
          delay_loss: boolean | null
          delay_segundos: number | null
          delay_win: number | null
          descricao: string | null
          digit_prediction_entrada: string | null
          digit_prediction_recuperacao: string | null
          direcao_entrada: string | null
          direcao_recuperacao: string | null
          duration_entrada: number | null
          duration_recuperacao: number | null
          duration_unit_entrada:
            | Database["public"]["Enums"]["duration_unit"]
            | null
          duration_unit_recuperacao:
            | Database["public"]["Enums"]["duration_unit"]
            | null
          filtros_entrada: string[] | null
          filtros_entrada_config: Json | null
          filtros_entrada_pct: number
          filtros_recuperacao: string[] | null
          filtros_recuperacao_config: Json | null
          filtros_recuperacao_pct: number
          icon_index: number
          id: string
          limite_perda: number | null
          mercado_entrada: string | null
          mercado_recuperacao: string | null
          modo_negociacao: Database["public"]["Enums"]["trading_mode"] | null
          nome: string
          pausa_duracao: number | null
          pausa_losses: number | null
          pausa_tecnica: boolean | null
          perfil_risco: Database["public"]["Enums"]["risk_profile"] | null
          perfis_recuperacao: Json | null
          precisao_max: number | null
          precisao_min: number | null
          recuperacao_ativa: boolean | null
          retorno_max: number | null
          retorno_min: number | null
          soros_level: number | null
          status: Database["public"]["Enums"]["strategy_status"]
          stop_ativar_pct: number | null
          stop_blindado: boolean | null
          stop_loss_blindado: boolean | null
          stop_proteger_pct: number | null
          tipo_entrada: string | null
          tipo_recuperacao: string | null
          updated_at: string
          user_id: string
          valor_entrada: number | null
        }
        Insert: {
          alvo_lucro?: number | null
          copiar_params?: boolean | null
          created_at?: string
          delay_loss?: boolean | null
          delay_segundos?: number | null
          delay_win?: number | null
          descricao?: string | null
          digit_prediction_entrada?: string | null
          digit_prediction_recuperacao?: string | null
          direcao_entrada?: string | null
          direcao_recuperacao?: string | null
          duration_entrada?: number | null
          duration_recuperacao?: number | null
          duration_unit_entrada?:
            | Database["public"]["Enums"]["duration_unit"]
            | null
          duration_unit_recuperacao?:
            | Database["public"]["Enums"]["duration_unit"]
            | null
          filtros_entrada?: string[] | null
          filtros_entrada_config?: Json | null
          filtros_entrada_pct?: number
          filtros_recuperacao?: string[] | null
          filtros_recuperacao_config?: Json | null
          filtros_recuperacao_pct?: number
          icon_index?: number
          id?: string
          limite_perda?: number | null
          mercado_entrada?: string | null
          mercado_recuperacao?: string | null
          modo_negociacao?: Database["public"]["Enums"]["trading_mode"] | null
          nome?: string
          pausa_duracao?: number | null
          pausa_losses?: number | null
          pausa_tecnica?: boolean | null
          perfil_risco?: Database["public"]["Enums"]["risk_profile"] | null
          perfis_recuperacao?: Json | null
          precisao_max?: number | null
          precisao_min?: number | null
          recuperacao_ativa?: boolean | null
          retorno_max?: number | null
          retorno_min?: number | null
          soros_level?: number | null
          status?: Database["public"]["Enums"]["strategy_status"]
          stop_ativar_pct?: number | null
          stop_blindado?: boolean | null
          stop_loss_blindado?: boolean | null
          stop_proteger_pct?: number | null
          tipo_entrada?: string | null
          tipo_recuperacao?: string | null
          updated_at?: string
          user_id: string
          valor_entrada?: number | null
        }
        Update: {
          alvo_lucro?: number | null
          copiar_params?: boolean | null
          created_at?: string
          delay_loss?: boolean | null
          delay_segundos?: number | null
          delay_win?: number | null
          descricao?: string | null
          digit_prediction_entrada?: string | null
          digit_prediction_recuperacao?: string | null
          direcao_entrada?: string | null
          direcao_recuperacao?: string | null
          duration_entrada?: number | null
          duration_recuperacao?: number | null
          duration_unit_entrada?:
            | Database["public"]["Enums"]["duration_unit"]
            | null
          duration_unit_recuperacao?:
            | Database["public"]["Enums"]["duration_unit"]
            | null
          filtros_entrada?: string[] | null
          filtros_entrada_config?: Json | null
          filtros_entrada_pct?: number
          filtros_recuperacao?: string[] | null
          filtros_recuperacao_config?: Json | null
          filtros_recuperacao_pct?: number
          icon_index?: number
          id?: string
          limite_perda?: number | null
          mercado_entrada?: string | null
          mercado_recuperacao?: string | null
          modo_negociacao?: Database["public"]["Enums"]["trading_mode"] | null
          nome?: string
          pausa_duracao?: number | null
          pausa_losses?: number | null
          pausa_tecnica?: boolean | null
          perfil_risco?: Database["public"]["Enums"]["risk_profile"] | null
          perfis_recuperacao?: Json | null
          precisao_max?: number | null
          precisao_min?: number | null
          recuperacao_ativa?: boolean | null
          retorno_max?: number | null
          retorno_min?: number | null
          soros_level?: number | null
          status?: Database["public"]["Enums"]["strategy_status"]
          stop_ativar_pct?: number | null
          stop_blindado?: boolean | null
          stop_loss_blindado?: boolean | null
          stop_proteger_pct?: number | null
          tipo_entrada?: string | null
          tipo_recuperacao?: string | null
          updated_at?: string
          user_id?: string
          valor_entrada?: number | null
        }
        Relationships: []
      }
      trade_history: {
        Row: {
          contract_id: string | null
          created_at: string
          direcao: string | null
          duration_unit: string | null
          duration_value: number | null
          id: string
          is_recuperacao: boolean | null
          lucro: number | null
          mercado: string | null
          modo: string | null
          preco_entrada: number | null
          preco_saida: number | null
          resultado: string | null
          session_id: string
          stake_source: string | null
          tipo: string | null
          ultimo_digito: number | null
          user_id: string
          valor_investido: number | null
        }
        Insert: {
          contract_id?: string | null
          created_at?: string
          direcao?: string | null
          duration_unit?: string | null
          duration_value?: number | null
          id?: string
          is_recuperacao?: boolean | null
          lucro?: number | null
          mercado?: string | null
          modo?: string | null
          preco_entrada?: number | null
          preco_saida?: number | null
          resultado?: string | null
          session_id: string
          stake_source?: string | null
          tipo?: string | null
          ultimo_digito?: number | null
          user_id: string
          valor_investido?: number | null
        }
        Update: {
          contract_id?: string | null
          created_at?: string
          direcao?: string | null
          duration_unit?: string | null
          duration_value?: number | null
          id?: string
          is_recuperacao?: boolean | null
          lucro?: number | null
          mercado?: string | null
          modo?: string | null
          preco_entrada?: number | null
          preco_saida?: number | null
          resultado?: string | null
          session_id?: string
          stake_source?: string | null
          tipo?: string | null
          ultimo_digito?: number | null
          user_id?: string
          valor_investido?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "trade_history_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "trading_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      trading_sessions: {
        Row: {
          blindado_ativo: boolean | null
          blindado_valor: number | null
          consecutive_losses_recovery: number | null
          consecutive_wins: number | null
          contract_buy_at: string | null
          created_at: string
          current_contract_id: string | null
          em_recuperacao: boolean | null
          em_recuperacao_parcelada: boolean | null
          ended_at: string | null
          exposure_atual: number | null
          id: string
          last_outcome: string | null
          last_tick_at: string | null
          last_trade_at: string | null
          last_trade_payout: number | null
          last_trade_stake: number | null
          losses_recuperacao: number | null
          lucro_atual: number | null
          lucro_maximo: number | null
          modo_atual: string | null
          next_recovery_stake: number | null
          parcela_atual: number | null
          parcelas_executadas: number | null
          paused_at: string | null
          prejuizo_acumulado_ciclo: number | null
          recovery_normal_losses: number | null
          saldo_atual: number | null
          saldo_inicial: number | null
          session_type: Database["public"]["Enums"]["session_type"]
          started_at: string | null
          status: string
          stop_reason: string | null
          strategy_id: string
          total_losses: number | null
          total_trades: number | null
          total_wins: number | null
          updated_at: string
          user_id: string
          valor_recuperar: number | null
          worker_id: string | null
        }
        Insert: {
          blindado_ativo?: boolean | null
          blindado_valor?: number | null
          consecutive_losses_recovery?: number | null
          consecutive_wins?: number | null
          contract_buy_at?: string | null
          created_at?: string
          current_contract_id?: string | null
          em_recuperacao?: boolean | null
          em_recuperacao_parcelada?: boolean | null
          ended_at?: string | null
          exposure_atual?: number | null
          id?: string
          last_outcome?: string | null
          last_tick_at?: string | null
          last_trade_at?: string | null
          last_trade_payout?: number | null
          last_trade_stake?: number | null
          losses_recuperacao?: number | null
          lucro_atual?: number | null
          lucro_maximo?: number | null
          modo_atual?: string | null
          next_recovery_stake?: number | null
          parcela_atual?: number | null
          parcelas_executadas?: number | null
          paused_at?: string | null
          prejuizo_acumulado_ciclo?: number | null
          recovery_normal_losses?: number | null
          saldo_atual?: number | null
          saldo_inicial?: number | null
          session_type?: Database["public"]["Enums"]["session_type"]
          started_at?: string | null
          status?: string
          stop_reason?: string | null
          strategy_id: string
          total_losses?: number | null
          total_trades?: number | null
          total_wins?: number | null
          updated_at?: string
          user_id: string
          valor_recuperar?: number | null
          worker_id?: string | null
        }
        Update: {
          blindado_ativo?: boolean | null
          blindado_valor?: number | null
          consecutive_losses_recovery?: number | null
          consecutive_wins?: number | null
          contract_buy_at?: string | null
          created_at?: string
          current_contract_id?: string | null
          em_recuperacao?: boolean | null
          em_recuperacao_parcelada?: boolean | null
          ended_at?: string | null
          exposure_atual?: number | null
          id?: string
          last_outcome?: string | null
          last_tick_at?: string | null
          last_trade_at?: string | null
          last_trade_payout?: number | null
          last_trade_stake?: number | null
          losses_recuperacao?: number | null
          lucro_atual?: number | null
          lucro_maximo?: number | null
          modo_atual?: string | null
          next_recovery_stake?: number | null
          parcela_atual?: number | null
          parcelas_executadas?: number | null
          paused_at?: string | null
          prejuizo_acumulado_ciclo?: number | null
          recovery_normal_losses?: number | null
          saldo_atual?: number | null
          saldo_inicial?: number | null
          session_type?: Database["public"]["Enums"]["session_type"]
          started_at?: string | null
          status?: string
          stop_reason?: string | null
          strategy_id?: string
          total_losses?: number | null
          total_trades?: number | null
          total_wins?: number | null
          updated_at?: string
          user_id?: string
          valor_recuperar?: number | null
          worker_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trading_sessions_strategy_id_fkey"
            columns: ["strategy_id"]
            isOneToOne: false
            referencedRelation: "strategies"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      duration_unit: "ticks" | "segundos" | "minutos"
      engine_command_status: "pending" | "processing" | "completed" | "failed"
      engine_command_type: "start" | "pause" | "resume" | "stop"
      risk_profile: "fixo" | "conservador" | "moderado" | "agressivo"
      session_type: "strategy" | "agent" | "copy" | "signal"
      strategy_status: "ativa" | "rascunho" | "desativada"
      trading_mode: "veloz" | "normal" | "preciso"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      duration_unit: ["ticks", "segundos", "minutos"],
      engine_command_status: ["pending", "processing", "completed", "failed"],
      engine_command_type: ["start", "pause", "resume", "stop"],
      risk_profile: ["fixo", "conservador", "moderado", "agressivo"],
      session_type: ["strategy", "agent", "copy", "signal"],
      strategy_status: ["ativa", "rascunho", "desativada"],
      trading_mode: ["veloz", "normal", "preciso"],
    },
  },
} as const
