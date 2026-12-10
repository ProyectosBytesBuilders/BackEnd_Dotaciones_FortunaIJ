import { Schema, model } from 'mongoose';
import { ROLES, ROLES_LIST } from '../constants/roles.js';
import { Document_Type } from '../constants/DocumentType.js';

const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const UserSchema = new Schema(
    {
        sampleData: { type: Boolean, default: undefined }, // Registro ficticio identificado para auditoría.
        name: {
            type: String, required: [true, 'El nombre es obligatorio'], trim: true,
            minlength: [3, 'El nombre debe tener al menos 3 caracteres'],
            maxlength: [50, 'El nombre no puede exceder los 50 caracteres']
        },
        lastName: {
            type: String, trim: true, default: '',
            maxlength: [50, 'El apellido no puede exceder los 50 caracteres']
        },
        documentType: {
            type: String, required: function () { return this.role !== ROLES.CLIENTE; }, trim: true,
            uppercase: true, enum: { values: Document_Type, message: `El tipo de documento debe ser: ${Document_Type.join(', ')}` }
        },
        documentNumber: {
            type: String, required: function () { return this.role !== ROLES.CLIENTE; }, trim: true,
            minlength: [3, 'El documento debe tener al menos 3 caracteres'],
            maxlength: [30, 'El documento no puede exceder los 30 caracteres']
        },
        email: {
            type: String, required: [true, 'El correo electrónico es obligatorio'], unique: true,
            trim: true, lowercase: true, match: [emailRegex, 'El correo electrónico no tiene un formato válido']
        },
        // Privados: no se incluyen en listados administrativos, login ni JWT.
        profilePhoto: { type: String, select: false, maxlength: 350000 },
        preferredShipping: { type: new Schema({
            receiverName: {type:String,required:true,maxlength:80}, phone:{type:String,required:true,maxlength:16},
            address:{type:String,required:true,maxlength:150},city:{type:String,required:true,maxlength:60},
            department:{type:String,required:true,maxlength:60},details:{type:String,maxlength:150,default:''}
        },{_id:false}), select:false },
        resetTokenHash: { type: String, select: false },
        resetTokenExpiresAt: { type: Date, select: false },
        resetRequestedAt: { type: Date, select: false },
        emailVerifiedAt: { type: Date, default: null },
        tokenVersion: { type: Number, default: 0, select: false },
        password: { type: String, required: [true, 'La contraseña es obligatoria'], select: false },
        role: { type: String, enum: { values: ROLES_LIST, message: `El rol debe ser: ${ROLES_LIST.join(', ')}` }, default: ROLES.CLIENTE },
        status: { type: Boolean, default: true },
        createdBy: { type: Schema.Types.ObjectId, ref: 'user', default: null }
    },
    {
        timestamps: true, versionKey: false,
        toJSON: { transform: (doc, ret) => { delete ret.profilePhoto; delete ret.preferredShipping; delete ret.password; delete ret.tokenVersion; delete ret.resetTokenHash; delete ret.resetTokenExpiresAt; delete ret.resetRequestedAt; return ret; } }
    }
);

// Las cuentas públicas aún sin documento no ocupan una clave única.
UserSchema.index({ documentNumber: 1 }, { name: 'documentNumber_real_unique', unique: true, partialFilterExpression: { documentNumber: { $type: 'string' } } });
// Índice normal: NO usar TTL en usuarios, borraría la cuenta completa.
UserSchema.index({ resetTokenHash: 1 }, { sparse: true, name: 'password_reset_hash' });
const UserModel = model('user', UserSchema);
export default UserModel;
