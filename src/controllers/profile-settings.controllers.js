import UserModel from '../models/user.model.js';
import {parseProfileSettings} from '../helpers/profile-settings.js';
const view = user => ({profilePhoto:user.profilePhoto ?? null,preferredShipping:user.preferredShipping ?? null});
export async function getProfileSettings(req,res) {
    try {
        const user=await UserModel.findOne({_id:req.userFound._id,status:true}).select('+profilePhoto +preferredShipping');
        if(!user) return res.status(401).json({msg:'Sesión inválida'});
        res.set('Cache-Control','no-store');
        return res.json({data:view(user)});
    }catch {return res.status(500).json({msg:'No se pudo consultar la configuración del perfil'});}
}
export async function updateProfileSettings(req,res) {
    let updates;
    try {updates=parseProfileSettings(req.body);}catch(error){return res.status(400).json({msg:error.message});}
    try {
        const user=await UserModel.findOneAndUpdate({_id:req.userFound._id,status:true},{$set:updates},{returnDocument:'after',runValidators:true}).select('+profilePhoto +preferredShipping');
        if(!user) return res.status(401).json({msg:'Sesión inválida'});
        res.set('Cache-Control','no-store');
        return res.json({msg:'Configuración guardada',data:view(user)});
    }catch(error){return res.status(error.name==='ValidationError'?400:500).json({msg:error.name==='ValidationError'?'Datos inválidos':'No se pudo guardar la configuración'});}
}
