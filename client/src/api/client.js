import axios from 'axios';

const baseURL = import.meta.env.VITE_API_URL?.trim() || '/api';

const api = axios.create({
  baseURL,
  timeout: 20000,
});

export const fetchSummary = async (hours = 24) => {
  const { data } = await api.get('/endpoints/summary', { params: { hours } });
  return data.data;
};

export const fetchEndpoints = async () => {
  const { data } = await api.get('/endpoints');
  return data.data;
};

export const createEndpoint = async (payload) => {
  const { data } = await api.post('/endpoints', payload);
  return data.data;
};

export const updateEndpoint = async (id, payload) => {
  const { data } = await api.patch(`/endpoints/${id}`, payload);
  return data.data;
};

export const deleteEndpoint = async (id) => {
  const { data } = await api.delete(`/endpoints/${id}`);
  return data;
};

export const checkEndpointNow = async (id) => {
  const { data } = await api.post(`/endpoints/${id}/check`);
  return data.data;
};

export const fetchEndpointMetrics = async (id, hours = 24) => {
  const { data } = await api.get(`/endpoints/${id}/metrics`, {
    params: { hours },
  });
  return data.data;
};

export const fetchIncidents = async (status) => {
  const params = status && status !== 'all' ? { status } : {};
  const { data } = await api.get('/incidents', { params });
  return data.data;
};

export const updateIncident = async (id, payload) => {
  const { data } = await api.patch(`/incidents/${id}`, payload);
  return data.data;
};

export const extractApiError = (error) => {
  const resData = error.response?.data;
  if (resData?.details?.length) {
    return resData.details.map((d) => `${d.field}: ${d.message}`).join(' • ');
  }
  return resData?.error || error.message || 'Something went wrong';
};
