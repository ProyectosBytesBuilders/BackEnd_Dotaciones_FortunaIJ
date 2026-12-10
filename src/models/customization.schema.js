import { Schema } from 'mongoose';
import { EMBROIDERY_TYPES, normalizeCustomization } from '../constants/customization.js';

export const CustomizationSchema = new Schema({
    embroidery: { type: String, enum: EMBROIDERY_TYPES, default: 'SIN_BORDADO' },
    embroideryDetail: { type: String, trim: true, maxlength: 200, default: '' },
    embroideryLocation: { type: String, trim: true, maxlength: 80, default: '' },
    sampleReference: { type: String, trim: true, maxlength: 150, default: '' },
    toneNote: { type: String, trim: true, maxlength: 100, default: '' }
}, { _id: false });
CustomizationSchema.pre('validate', function () {
    try { normalizeCustomization(this.toObject()); }
    catch (error) { this.invalidate('embroidery', error.message); }
});

export const VariantSnapshotSchema = new Schema({
    code: { type: String, maxlength: 30 },
    material: { type: String, maxlength: 80 },
    color: { type: String, maxlength: 50 },
    size: { type: String, maxlength: 20 }
}, { _id: false });
