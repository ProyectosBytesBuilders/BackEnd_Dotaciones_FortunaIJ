import {randomBytes} from 'node:crypto';
import mongoose from 'mongoose';
import {ActiveSession} from '../models/enterprise.model.js';
import {generateToken,validateToken} from '../helpers/jwt.helpers.js';
// Legacy JWT remain valid until expiry; all real new sessions get a unique server record.
export async function issueSession(payload,req){const sid=randomBytes(24).toString('hex');const token=generateToken({...payload,sid});const decoded=validateToken(token);await ActiveSession.create({user:payload._id,sid,version:payload.version,expiresAt:new Date(decoded.exp*1000),device:String(req.get('user-agent')||'Navegador').slice(0,250)});return token;}
export async function checkSession(payload){if(!payload.sid)return true;return Boolean(await ActiveSession.exists({user:payload._id,sid:payload.sid,version:payload.version,expiresAt:{$gt:new Date()}}));}
export async function renewSession(payload,sid){if(!sid)return generateToken(payload);const token=generateToken({...payload,sid});const decoded=validateToken(token);const result=await ActiveSession.updateOne({user:payload._id,sid,version:payload.version,expiresAt:{$gt:new Date()}},{$set:{expiresAt:new Date(decoded.exp*1000)}});if(!result.matchedCount)return null;return token;}
