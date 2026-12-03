import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

export const api = axios.create({
  baseURL: API_BASE_URL,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function getErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    return err.response?.data?.message || '요청 처리 중 오류가 발생했습니다.';
  }
  return '알 수 없는 오류가 발생했습니다.';
}

export interface User {
  id: number;
  email: string;
  nickname: string;
  role: string;
}

export interface GroupBuy {
  id: number;
  host_id: number;
  host_nickname?: string;
  title: string;
  description: string;
  price: number;
  target_qty: number;
  remaining_qty: number;
  deadline: string;
  status: 'OPEN' | 'CLOSED' | 'COMPLETED' | 'CANCELED';
  created_at: string;
}

export interface Participation {
  id: number;
  group_buy_id: number;
  user_id: number;
  nickname?: string;
  quantity: number;
  status: 'ACTIVE' | 'CANCELED';
  created_at: string;
  title?: string;
  price?: number;
  group_buy_status?: 'OPEN' | 'CLOSED' | 'COMPLETED' | 'CANCELED';
  deadline?: string;
}