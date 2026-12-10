import {queueNotice} from '../services/enterprise-mail.js';
import PqrsModel from '../models/pqrs.model.js';
import { isValidObjectId } from 'mongoose';
import handleMongooseError from '../helpers/handle-mongoose-error.helper.js';
import {
    dbCreatePqrs,
    dbGetPqrs,
    dbGetPqrsById,
    dbUpdatePqrs,
    dbDeletePqrs
} from '../services/pqrs.services.js';

// Campos que el personal puede modificar. usuario, anonimo y fecha los controla el servidor.
const UPDATABLE_FIELDS = [ 'tipo', 'descripcion', 'archivo_adjunto', 'estado' ];

const MAX_DESCRIPTION = 2000;
const MAX_ATTACHMENT = 500;

// Convierte los errores de Mongoose en 400 y deja lo demás como 500 (formato unificado: { msg, errors? }).
const handleError = ( error, res, fallbackMsg ) => {
    const validationErrors = handleMongooseError( error );

    if ( validationErrors ) {
        return res.status( 400 ).json( validationErrors );
    }

    console.error( error );
    return res.status( 500 ).json({ msg: fallbackMsg });
};

const invalidIdResponse = ( res ) =>
    res.status( 400 ).json({ msg: 'El id de la PQRS no tiene un formato válido' });

// Valida longitudes y tipos de los textos libres (evita cuerpos enormes o valores no texto).
const validateTexts = ({ descripcion, archivo_adjunto }) => {
    if ( descripcion !== undefined && ( typeof descripcion !== 'string' || descripcion.length > MAX_DESCRIPTION ) ) {
        return `descripcion debe ser texto de máximo ${ MAX_DESCRIPTION } caracteres`;
    }

    if ( archivo_adjunto !== undefined && archivo_adjunto !== null &&
        ( typeof archivo_adjunto !== 'string' || archivo_adjunto.length > MAX_ATTACHMENT ) ) {
        return `archivo_adjunto debe ser texto de máximo ${ MAX_ATTACHMENT } caracteres`;
    }

    return null;
};

// POST /api/pqrs  (público; si llega un token válido la PQRS queda vinculada al usuario)
const createPqrs = async ( req, res ) => {
    try {
        const { tipo, descripcion, archivo_adjunto = null, anonimo = false, asunto = "", contactoNombre = "", contactoEmail = "", area = "" } = req.body ?? {};

        if ( typeof tipo !== 'string' || typeof descripcion !== 'string' ) {
            return res.status( 400 ).json({ msg: 'tipo y descripcion son obligatorios y deben ser texto' });
        }

        const textError = validateTexts({ descripcion, archivo_adjunto });
        if ( textError ) return res.status( 400 ).json({ msg: textError });

        // Es anónima si el usuario lo pide o si no hay sesión.
        const anonymous = anonimo === true || (!req.userFound && !contactoEmail);

        if ([asunto, contactoNombre, contactoEmail, area].some(v => typeof v !== 'string') || typeof anonimo !== 'boolean' || (contactoEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactoEmail))) return res.status(400).json({msg: 'Datos de contacto inválidos'});
        const data = await dbCreatePqrs({
            asunto, area, contactoNombre: anonymous ? '' : contactoNombre, contactoEmail: anonymous ? '' : contactoEmail,
            tipo,
            descripcion,
            archivo_adjunto,
            anonimo: anonymous,
            usuario: anonymous ? null : (req.userFound?._id ?? null),
            id_cliente: null
        });

        return res.status( 201 ).json({ msg: 'PQRS registrada correctamente', data });
    } catch ( error ) {
        return handleError( error, res, 'No se pudo registrar la PQRS' );
    }
};

// GET /api/pqrs  (GERENTE_GENERAL y EMPLEADO)
const getPqrs = async ( req, res ) => {
    try {
        const data = await dbGetPqrs();

        return res.status( 200 ).json({ msg: 'Lista de PQRS', total: data.length, data });
    } catch ( error ) {
        return handleError( error, res, 'No se pudieron obtener las PQRS' );
    }
};

// GET /api/pqrs/:id
const getPqrsById = async ( req, res ) => {
    try {
        if ( ! isValidObjectId( req.params.id ) ) return invalidIdResponse( res );

        const data = await dbGetPqrsById( req.params.id );

        if ( ! data ) return res.status( 404 ).json({ msg: 'No se encontró la PQRS solicitada' });

        return res.status( 200 ).json({ msg: 'PQRS encontrada', data });
    } catch ( error ) {
        return handleError( error, res, 'No se pudo consultar la PQRS' );
    }
};

// PUT (replace = true) exige tipo y descripcion; PATCH (replace = false) acepta cualquiera de los campos permitidos.
const updatePqrs = async ( req, res, replace = false ) => {
    try {
        if ( ! isValidObjectId( req.params.id ) ) return invalidIdResponse( res );

        const body = req.body ?? {};
        const input = Object.fromEntries(
            Object.entries( body ).filter( ( [ key ] ) => UPDATABLE_FIELDS.includes( key ) )
        );

        if ( ! Object.keys( input ).length ) {
            return res.status( 400 ).json({ msg: 'Debes enviar campos válidos para actualizar' });
        }

        if ( replace && ( ! input.tipo || ! input.descripcion ) ) {
            return res.status( 400 ).json({ msg: 'Para PUT debes enviar tipo y descripcion' });
        }

        // Evita inyección NoSQL: los campos de texto deben ser texto real.
        if ( [ input.tipo, input.estado ].some( value => value !== undefined && typeof value !== 'string' ) ) {
            return res.status( 400 ).json({ msg: 'tipo y estado deben ser texto' });
        }

        const textError = validateTexts( input );
        if ( textError ) return res.status( 400 ).json({ msg: textError });

        const data = await dbUpdatePqrs( req.params.id, input );

        if ( ! data ) return res.status( 404 ).json({ msg: 'No se encontró la PQRS para actualizar' });

        if(input.estado&&data.usuario&&!data.anonimo) await queueNotice(data.usuario,'Actualización de PQRS | Fortuna IJ',`Tu solicitud cambió al estado ${data.estado}. Consulta tu cuenta.`).catch(()=>console.error('No se pudo registrar aviso PQRS'));
        return res.status( 200 ).json({ msg: 'PQRS actualizada correctamente', data });
    } catch ( error ) {
        return handleError( error, res, 'No se pudo actualizar la PQRS' );
    }
};

const replacePqrs = ( req, res ) => updatePqrs( req, res, true );
const patchPqrs = ( req, res ) => updatePqrs( req, res, false );

// DELETE /api/pqrs/:id
const deletePqrs = async ( req, res ) => {
    try {
        if ( ! isValidObjectId( req.params.id ) ) return invalidIdResponse( res );

        const data = await dbDeletePqrs( req.params.id );

        if ( ! data ) return res.status( 404 ).json({ msg: 'No se encontró la PQRS para eliminar' });

        return res.status( 200 ).json({ msg: 'PQRS eliminada correctamente', data });
    } catch ( error ) {
        return handleError( error, res, 'No se pudo eliminar la PQRS' );
    }
};

export { createPqrs, getPqrs, getPqrsById, replacePqrs, patchPqrs, deletePqrs };

export const getMyPqrs = async (req, res) => {
    try { return res.json({data: await PqrsModel.find({usuario: req.userFound._id, anonimo: false}).sort({fecha: -1})}); }
    catch (error) { return handleError(error, res, 'No se pudieron consultar tus PQRS'); }
};

// Propiedad y estado se comprueban en la misma operación de escritura.
export const updateMyPqrs = async (req,res) => {
    try {
        if(!isValidObjectId(req.params.id))return invalidIdResponse(res);
        const {tipo,asunto,descripcion,archivo_adjunto=null}=req.body??{};
        if(!['peticion','queja','reclamo','sugerencia'].includes(tipo)||typeof asunto!=='string'||!asunto.trim()||asunto.length>150||typeof descripcion!=='string'||descripcion.trim().length<10||validateTexts({descripcion,archivo_adjunto}))return res.status(400).json({msg:'Datos de PQRS inválidos'});
        if(Object.keys(req.body??{}).some(k=>!['tipo','asunto','descripcion','archivo_adjunto'].includes(k)))return res.status(400).json({msg:'No puedes modificar el estado o propietario de la PQRS'});
        const data=await PqrsModel.findOneAndUpdate({_id:req.params.id,usuario:req.userFound._id,anonimo:false,estado:'abierto'},{$set:{tipo,asunto:asunto.trim(),descripcion:descripcion.trim(),archivo_adjunto}},{returnDocument: 'after',runValidators:true});
        if(!data)return res.status(404).json({msg:'Solicitud propia abierta no encontrada'});
        return res.json({msg:'Solicitud actualizada',data});
    }catch(e){return handleError(e,res,'No se pudo actualizar la solicitud');}
};
export const deleteMyPqrs = async (req,res) => {
    try {
        if(!isValidObjectId(req.params.id))return invalidIdResponse(res);
        const data=await PqrsModel.findOneAndDelete({_id:req.params.id,usuario:req.userFound._id,anonimo:false,estado:'abierto'});
        if(!data)return res.status(404).json({msg:'Solicitud propia abierta no encontrada'});
        return res.json({msg:'Solicitud eliminada'});
    }catch(e){return handleError(e,res,'No se pudo eliminar la solicitud');}
};
